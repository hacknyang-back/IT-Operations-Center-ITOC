const LOCAL_HOSTS = ['localhost', '127.0.0.1'];
/** 운영 DB(itoc)는 여기에 절대 넣지 않는다. 개발과 같은 서버에 있어 이름으로만 구분된다. */
const RESETTABLE = ['itoc_dev', 'itoc_test'];

/** 모든 데이터를 지워도 되는 DB인지 확인하고, 아니면 예외를 던진다. */
export function assertResettable(url: string) {
  const { hostname, pathname, search } = new URL(url);
  const database = pathname.slice(1);
  // ?host= 같은 쿼리 파라미터는 실제 접속 대상을 바꿀 수 있다.
  if (!LOCAL_HOSTS.includes(hostname) || search !== '') {
    throw new Error('로컬 DB가 아니므로 초기화할 수 없습니다.');
  }
  if (!RESETTABLE.includes(database)) {
    throw new Error(`초기화 대상이 아닌 DB입니다: ${database} (허용: ${RESETTABLE.join(', ')})`);
  }
}
