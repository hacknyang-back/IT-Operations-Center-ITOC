import type { FastifyBaseLogger, FastifyReply } from 'fastify';
import pg from 'pg';
import { AppError } from '../../lib/errors.ts';

/**
 * 바뀐 것을 화면에 바로 알린다(SSE). DB 트리거가 커밋된 변경만 pg_notify로 보내고, 여기서 화면마다 나눠 준다.
 * 화면에는 "무엇이 바뀌었다"만 가고, 내용은 권한을 검사하는 API로 다시 읽는다.
 */

const CHANNEL = 'itoc_changes';
const HEARTBEAT = 25_000;
/** 한 번 저장할 때 여러 표가 바뀐다. 잠깐 모아 한 번만 알린다. */
const GATHER = 200;
const RECONNECT = 5_000;

export interface Subscriber {
  /** 한도를 나누는 묶음. 직원 화면이 아무리 많아도 IT팀 화면이 밀려나지 않는다. */
  pool: 'staff' | 'requester';
  /** 같은 사람이 여는 수를 제한하는 열쇠 */
  key: string;
  /** 이 변경을 이 화면에 알릴지 */
  wants(topic: string): boolean;
  /** 로그인·권한이 그대로인지 다시 본다. false면 끊는다. */
  recheck(): Promise<boolean>;
  /** 이 변경이 오면 알리기 전에 recheck를 먼저 한다. */
  guards(topic: string): boolean;
}

/** 화면 하나가 nginx의 연결을 둘(브라우저 쪽, API 쪽) 쓴다. 기본값 768개를 넘지 않게 합쳐 250개까지 연다. */
const LIMITS = { staff: { total: 100, each: 6 }, requester: { total: 150, each: 20 } };

interface Stream extends Subscriber {
  send(text: string): void;
  end(): void;
  gather?: NodeJS.Timeout;
  mustCheck: boolean;
  checking: boolean;
  opened: boolean;
}

export function createLive(databaseUrl: string, log: FastifyBaseLogger) {
  const streams = new Set<Stream>();
  let listener: Promise<pg.Client> | undefined;
  let closed = false;

  const endAll = () => {
    for (const s of streams) s.end();
  };

  /** 화면이 하나도 없으면 연결하지 않는다. 끊기면 화면도 모두 끊어, 다시 이을 때 전부 새로 읽게 한다. */
  function listen() {
    if (listener) return listener;
    const client = new pg.Client({
      connectionString: databaseUrl,
      connectionTimeoutMillis: 3000,
      keepAlive: true,
    });
    let ready = false;
    const lost = (err?: Error) => {
      // 오류와 end가 모두 올 수 있다. 이미 교체된 연결은 새 구독자를 끊지 않는다.
      if (!ready || listener !== attempt || closed) return;
      log.warn(err, '실시간 알림용 DB 연결이 끊어졌습니다.');
      listener = undefined;
      endAll();
      if (err) void client.end().catch(() => undefined);
    };
    client.on('error', lost);
    client.once('end', () => lost());
    client.on('notification', ({ payload = '' }) => {
      if (listener === attempt) announce(payload);
    });
    const attempt = (async () => {
      try {
        await client.connect();
        await client.query(`LISTEN ${CHANNEL}`);
        ready = true;
        return client;
      } catch (error) {
        await client.end().catch(() => undefined);
        throw error;
      }
    })();
    listener = attempt;
    attempt.catch(() => {
      // 접속할 때마다 새로 시도하면 DB가 멈춘 동안 화면 수만큼 연결을 시도한다.
      setTimeout(() => {
        // 그 사이 새로 이은 연결을 잊으면 아무도 닫지 못한다.
        if (listener === attempt) listener = undefined;
      }, RECONNECT).unref();
    });
    return listener;
  }

  function announce(topic: string) {
    for (const s of streams) {
      const guarded = s.guards(topic);
      if (!guarded && !s.wants(topic)) continue;
      s.mustCheck ||= guarded;
      if (!s.opened) continue;
      s.gather ??= setTimeout(() => void flush(s), GATHER);
    }
  }

  async function flush(s: Stream) {
    s.gather = undefined;
    // 재검사 중에는 다음 묶음도 보내지 않는다. 권한 변경 신호가 앞질러질 수 있다.
    if (s.checking) {
      s.gather = setTimeout(() => void flush(s), GATHER);
      return;
    }
    const check = s.mustCheck;
    s.mustCheck = false;
    if (check && !(await alive(s))) return;
    if (s.mustCheck || !streams.has(s)) return;
    s.send('event: change\ndata: {}\n\n');
  }

  async function alive(s: Stream) {
    s.checking = true;
    const ok = await s.recheck().catch(() => false);
    s.checking = false;
    if (!ok) s.end();
    return ok && streams.has(s);
  }

  const heartbeat = setInterval(() => {
    for (const s of streams) {
      if (s.opened && !s.checking) void alive(s).then((ok) => ok && s.send(': 확인\n\n'));
    }
  }, HEARTBEAT);
  heartbeat.unref();

  /**
   * 이 응답을 열어 둔다. 자리가 없거나 DB 연결이 안 되면 BUSY, 한 사람이 너무 많이 열면 TOO_MANY_REQUESTS이고,
   * 화면은 정해진 간격으로 다시 묻는다.
   */
  async function open(reply: FastifyReply, subscriber: Subscriber) {
    const same = [...streams].filter((s) => s.pool === subscriber.pool);
    const limit = LIMITS[subscriber.pool];
    // 한 사람이 너무 많이 연 것은 서버가 바쁜 것과 다르다. nginx의 주소별 한도와 같은 429로 답한다.
    if (same.filter((s) => s.key === subscriber.key).length >= limit.each)
      throw new AppError('TOO_MANY_REQUESTS');
    if (closed || same.length >= limit.total) throw new AppError('BUSY');
    const { raw } = reply;
    const stream: Stream = {
      ...subscriber,
      mustCheck: false,
      checking: false,
      opened: false,
      send: (text) => {
        if (!reply.sent) return; // 아직 열지 않았다. 열리면 화면이 처음부터 새로 읽는다.
        // 받지 못하는 화면에 계속 쌓지 않는다. 끊으면 화면이 다시 이어 새로 읽는다.
        if (raw.writable && !raw.write(text) && raw.writableLength > 64 * 1024) stream.end();
      },
      end: () => {
        if (!streams.delete(stream)) return;
        clearTimeout(stream.gather);
        // 아직 열지 않은 응답은 아래에서 BUSY로 답한다.
        if (reply.sent) raw.end();
      },
    };
    // 기다리는 동안에도 자리를 차지해야 동시에 여러 개를 열어 한도를 넘지 못한다.
    streams.add(stream);
    try {
      await listen();
    } catch {
      stream.end();
      throw new AppError('BUSY');
    }
    // 연결을 기다리는 사이에 화면이 닫혔거나 로그아웃했을 수 있다.
    if (!(await alive(stream)) || raw.destroyed || !streams.has(stream)) {
      stream.end();
      throw new AppError('BUSY');
    }
    stream.opened = true;
    if (stream.mustCheck) stream.gather = setTimeout(() => void flush(stream), GATHER);
    reply.hijack();
    raw.on('close', stream.end);
    raw.on('error', stream.end);
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    });
    raw.write('event: ready\ndata: {}\n\n');
  }

  return {
    open,
    size: () => streams.size,
    /** 열린 응답이 남아 있으면 서버가 끝나지 않으므로 먼저 끊는다. */
    async close() {
      closed = true;
      clearInterval(heartbeat);
      endAll();
      const client = await listener?.catch(() => undefined);
      await client?.end();
    },
  };
}
export type Live = ReturnType<typeof createLive>;
