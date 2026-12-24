// 샘플 데이터에 쓰는 문구와 목록. 실제 회사·사람·장비가 아니다.

export const DEPARTMENTS = [
  { code: 'MGMT', name: '경영지원팀', floor: '2층', headcount: 16 },
  { code: 'HR', name: '인사팀', floor: '2층', headcount: 12 },
  { code: 'FIN', name: '재무팀', floor: '2층', headcount: 14 },
  { code: 'SALES1', name: '영업1팀', floor: '3층', headcount: 28 },
  { code: 'SALES2', name: '영업2팀', floor: '3층', headcount: 26 },
  { code: 'MKT', name: '마케팅팀', floor: '3층', headcount: 18 },
  { code: 'PROD', name: '생산관리팀', floor: '4층', headcount: 30 },
  { code: 'QA', name: '품질보증팀', floor: '4층', headcount: 20 },
  { code: 'RND', name: '연구개발팀', floor: '5층', headcount: 36 },
  { code: 'IT', name: 'IT팀', floor: '5층', headcount: 0 },
] as const;

export const SURNAMES = [...'김이박최정강조윤장임한오서신권황안송류홍'];
export const GIVEN_NAMES = (
  '민준 서연 도윤 서윤 예준 지우 시우 하은 주원 하윤 지호 민서 지훈 채원 준서 수아 건우 지민 현우 지안 ' +
  '우진 다은 선우 은서 연우 예은 정우 수빈 승현 소율 동현 유진 재윤 혜진 성민 미영 상훈 은정 태호 보라'
).split(' ');

export const PC_MODELS = {
  LAPTOP: [
    ['LG전자', 'gram 16', 'Core Ultra 7'],
    ['삼성전자', '갤럭시북5 Pro', 'Core Ultra 5'],
    ['Lenovo', 'ThinkPad T14 Gen 5', 'Core Ultra 5'],
  ],
  DESKTOP: [
    ['Dell', 'OptiPlex 7020', 'Core i5-14500'],
    ['HP', 'Elite Mini 800 G9', 'Core i5-13500'],
  ],
} as const;

export interface DeviceGroup {
  type: 'MONITOR' | 'PRINTER' | 'SERVER' | 'SWITCH' | 'ROUTER' | 'AP' | 'FIREWALL' | 'NAC';
  prefix: string;
  manufacturer: string;
  model: string;
  count: number;
  /** 네트워크 장비만: 역할 */
  role?: string;
}
export const DEVICES: readonly DeviceGroup[] = [
  { type: 'MONITOR', prefix: 'MN', manufacturer: 'LG전자', model: '27UP850N', count: 10 },
  { type: 'PRINTER', prefix: 'PR', manufacturer: 'Canon', model: 'imageRUNNER C3326', count: 10 },
  { type: 'SERVER', prefix: 'SV', manufacturer: 'Dell', model: 'PowerEdge R660', count: 6 },
  {
    type: 'SWITCH',
    prefix: 'SW',
    manufacturer: 'Cisco',
    model: 'C9300-48P',
    count: 2,
    role: '코어',
  },
  {
    type: 'SWITCH',
    prefix: 'SW',
    manufacturer: 'Cisco',
    model: 'C9200L-24P',
    count: 6,
    role: '액세스',
  },
  {
    type: 'ROUTER',
    prefix: 'RT',
    manufacturer: 'Cisco',
    model: 'ISR 4331',
    count: 1,
    role: '경계',
  },
  { type: 'AP', prefix: 'AP', manufacturer: 'Aruba', model: 'AP-635', count: 10, role: '무선' },
  {
    type: 'FIREWALL',
    prefix: 'FW',
    manufacturer: 'Fortinet',
    model: 'FortiGate 100F',
    count: 2,
    role: '경계 방화벽',
  },
  {
    type: 'NAC',
    prefix: 'NC',
    manufacturer: 'Genian',
    model: 'NAC Center',
    count: 1,
    role: '접근 제어',
  },
];

export const VLANS = [
  { vlanNo: 10, name: '사무', description: '직원 업무용 PC' },
  { vlanNo: 20, name: '서버', description: '사내 서버' },
  { vlanNo: 30, name: '무선', description: '사내 Wi-Fi' },
  { vlanNo: 40, name: '관리망', description: '네트워크 장비·서버 관리 포트' },
  { vlanNo: 50, name: '프린터', description: '프린터·복합기' },
] as const;

export const SUBNETS = [
  {
    key: 'OFFICE_A',
    prefix: '10.10.10',
    bits: 24,
    name: '사무 A (2~3층)',
    vlanNo: 10,
    purpose: '사무',
  },
  {
    key: 'OFFICE_B',
    prefix: '10.10.11',
    bits: 24,
    name: '사무 B (4~5층)',
    vlanNo: 10,
    purpose: '사무',
  },
  { key: 'SERVER', prefix: '10.10.20', bits: 26, name: '서버', vlanNo: 20, purpose: '서버' },
  { key: 'WIFI', prefix: '10.10.30', bits: 24, name: '사내 Wi-Fi', vlanNo: 30, purpose: '무선' },
  { key: 'MGMT', prefix: '10.10.40', bits: 27, name: '장비 관리', vlanNo: 40, purpose: '관리망' },
  { key: 'PRINTER', prefix: '10.10.50', bits: 27, name: '프린터', vlanNo: 50, purpose: '프린터' },
] as const;
export type SubnetKey = (typeof SUBNETS)[number]['key'];

export interface Scenario {
  title: string;
  description: string;
  activity: string;
  resolution: string;
  /** 실제 작업시간 범위(분) */
  minutes: readonly [number, number];
}

/** weight: 요청 비중, agents: 주 담당자(0~3 = A~D) */
export const REQUEST_SCENARIOS: Record<
  string,
  { weight: number; agents: readonly number[]; items: readonly Scenario[] }
> = {
  PC: {
    weight: 28,
    agents: [0, 0, 2],
    items: [
      {
        title: '노트북 전원이 켜지지 않습니다',
        description: '아침에 출근해서 전원을 눌렀는데 반응이 없습니다. 어댑터는 연결되어 있습니다.',
        activity: '방전 초기화 후 어댑터 교체, 부팅 확인',
        resolution: '불량 어댑터를 교체해 정상 부팅을 확인했습니다.',
        minutes: [20, 60],
      },
      {
        title: 'PC가 너무 느려졌어요',
        description: '엑셀 파일 하나 여는 데 1분 넘게 걸립니다. 며칠 전부터 심해졌습니다.',
        activity: '시작 프로그램 정리, 디스크 여유 공간 확보, 메모리 점검',
        resolution: '불필요한 시작 프로그램을 정리하고 디스크 공간을 확보했습니다.',
        minutes: [25, 70],
      },
      {
        title: '블루스크린이 반복됩니다',
        description: '하루에 두세 번 파란 화면이 뜨면서 재부팅됩니다.',
        activity: '덤프 분석, 그래픽 드라이버 재설치',
        resolution: '충돌하던 그래픽 드라이버를 교체한 뒤 재발하지 않음을 확인했습니다.',
        minutes: [40, 120],
      },
      {
        title: '모니터 화면이 안 나옵니다',
        description: '보조 모니터만 신호 없음으로 나옵니다.',
        activity: '케이블·포트 점검, HDMI 케이블 교체',
        resolution: '접촉 불량 케이블을 교체했습니다.',
        minutes: [10, 30],
      },
      {
        title: '노트북 배터리가 금방 닳아요',
        description: '완충해도 한 시간을 못 갑니다. 외근이 많아 불편합니다.',
        activity: '배터리 성능 측정, 배터리 교체',
        resolution: '성능이 떨어진 배터리를 교체했습니다.',
        minutes: [30, 60],
      },
    ],
  },
  NETWORK: {
    weight: 18,
    agents: [1],
    items: [
      {
        title: '노트북 네트워크가 안 돼요',
        description: '유선랜을 꽂아도 인터넷과 사내 시스템이 모두 열리지 않습니다.',
        activity: 'IP 설정과 스위치 포트 상태 확인, 포트 VLAN 수정',
        resolution: '스위치 포트의 VLAN 설정 오류를 수정했습니다.',
        minutes: [20, 80],
      },
      {
        title: 'VPN이 접속되지 않습니다',
        description: '재택 근무 중인데 인증 실패 메시지가 나옵니다.',
        activity: 'VPN 계정 상태와 인증서 확인, 프로필 재설치',
        resolution: '만료된 인증서를 갱신하고 접속을 확인했습니다.',
        minutes: [15, 50],
      },
      {
        title: '회의실 와이파이가 자주 끊겨요',
        description: '화상회의 중에 두세 번씩 끊깁니다.',
        activity: 'AP 채널 간섭 측정, 채널 변경',
        resolution: '간섭이 적은 채널로 바꾸고 신호 세기를 확인했습니다.',
        minutes: [30, 90],
      },
      {
        title: '특정 사이트만 접속이 안 됩니다',
        description: '거래처 발주 사이트가 차단 화면으로 나옵니다.',
        activity: '방화벽 차단 로그 확인, 예외 정책 검토',
        resolution: '업무 목적을 확인하고 접속 예외를 적용했습니다.',
        minutes: [15, 45],
      },
    ],
  },
  SOFTWARE: {
    weight: 18,
    agents: [3],
    items: [
      {
        title: '오피스 설치 요청',
        description: '새로 받은 PC에 엑셀과 파워포인트가 없습니다.',
        activity: '오피스 설치 및 라이선스 인증',
        resolution: '설치와 라이선스 인증을 마쳤습니다.',
        minutes: [20, 40],
      },
      {
        title: 'ERP 실행 시 오류가 납니다',
        description: '로그인 후 바로 오류 창이 뜨고 종료됩니다.',
        activity: '클라이언트 캐시 삭제 후 재설치',
        resolution: '손상된 클라이언트를 재설치해 정상 실행을 확인했습니다.',
        minutes: [25, 80],
      },
      {
        title: '설계 프로그램 라이선스 만료',
        description: '라이선스가 만료되었다고 나오면서 저장이 안 됩니다.',
        activity: '라이선스 서버 확인, 사용권 재할당',
        resolution: '사용권을 다시 할당했습니다.',
        minutes: [15, 50],
      },
      {
        title: '윈도우 업데이트 후 프로그램이 안 열려요',
        description: '어제 업데이트 이후 사내 메신저가 실행되지 않습니다.',
        activity: '호환성 확인, 메신저 최신 버전 설치',
        resolution: '메신저를 최신 버전으로 올려 해결했습니다.',
        minutes: [15, 45],
      },
    ],
  },
  PRINTER: {
    weight: 11,
    agents: [2, 3],
    items: [
      {
        title: '프린터 용지 걸림이 반복됩니다',
        description: '열 장에 한 번꼴로 걸립니다.',
        activity: '급지 롤러 청소 및 교체',
        resolution: '마모된 급지 롤러를 교체했습니다.',
        minutes: [20, 50],
      },
      {
        title: '인쇄하면 줄이 생겨요',
        description: '출력물 왼쪽에 검은 줄이 계속 나옵니다.',
        activity: '드럼 상태 점검, 드럼 유닛 교체',
        resolution: '드럼 유닛을 교체했습니다.',
        minutes: [15, 40],
      },
      {
        title: '복합기 스캔 파일이 안 옵니다',
        description: '스캔은 되는데 공유폴더에 파일이 저장되지 않습니다.',
        activity: '스캔 저장 계정의 비밀번호 갱신',
        resolution: '저장용 계정 정보를 갱신하고 스캔을 확인했습니다.',
        minutes: [15, 35],
      },
    ],
  },
  ACCOUNT: {
    weight: 17,
    agents: [0],
    items: [
      {
        title: '비밀번호를 잊어버렸습니다',
        description: '휴가 다녀온 뒤 로그인이 안 됩니다.',
        activity: '본인 확인 후 비밀번호 초기화',
        resolution: '본인 확인 후 임시 비밀번호를 발급했습니다.',
        minutes: [5, 15],
      },
      {
        title: '공유폴더 접근 권한 요청',
        description: '프로젝트 폴더에 들어가면 권한이 없다고 나옵니다. 팀장님 승인은 받았습니다.',
        activity: '승인 내역 확인, 폴더 권한 부여',
        resolution: '읽기·쓰기 권한을 부여했습니다.',
        minutes: [10, 25],
      },
      {
        title: '메일 용량이 가득 찼어요',
        description: '메일 수신이 안 된다고 거래처에서 연락이 왔습니다.',
        activity: '보관 정책 적용, 용량 증설',
        resolution: '오래된 메일을 보관함으로 옮기고 용량을 늘렸습니다.',
        minutes: [10, 30],
      },
    ],
  },
  ETC: {
    weight: 8,
    agents: [0, 1, 2, 3],
    items: [
      {
        title: '자리 이동으로 PC 이전 요청',
        description: '다음 주에 자리를 옮깁니다. PC와 전화기를 옮겨 주세요.',
        activity: 'PC·전화기 이전 설치, 네트워크 확인',
        resolution: '이전 설치와 네트워크 접속을 확인했습니다.',
        minutes: [30, 80],
      },
      {
        title: '회의실 화면 공유가 안 됩니다',
        description: '노트북을 연결해도 TV에 화면이 나오지 않습니다.',
        activity: '입력 설정 변경, 무선 공유 장치 재설정',
        resolution: '공유 장치를 재설정했습니다.',
        minutes: [10, 30],
      },
    ],
  },
};

export const INTERNAL_SCENARIOS: Record<
  string,
  { agents: readonly number[]; items: readonly Scenario[] }
> = {
  INSPECTION: {
    agents: [1, 2],
    items: [
      {
        title: '서버실 주간 점검',
        description: '온도·습도, UPS, 장비 경고등을 확인한다.',
        activity: '온습도와 UPS 부하 기록, 경고등 확인',
        resolution: '이상 없음. 온도 22도, UPS 부하 41%.',
        minutes: [30, 50],
      },
      {
        title: '네트워크 장비 월간 점검',
        description: '스위치·방화벽의 로그와 포트 오류를 확인한다.',
        activity: '장비 로그 검토, 포트 오류 수집',
        resolution: '오류가 늘던 포트 1개의 케이블을 교체했습니다.',
        minutes: [60, 120],
      },
    ],
  },
  BACKUP_CHECK: {
    agents: [2],
    items: [
      {
        title: '서버 백업 복원 점검',
        description: '최근 백업본을 시험 서버에 복원해 본다.',
        activity: '시험 서버에 복원 후 파일 수 비교',
        resolution: '복원에 성공했고 파일 수가 일치합니다.',
        minutes: [60, 150],
      },
      {
        title: '일일 백업 결과 확인',
        description: '야간 백업 작업의 성공 여부를 확인한다.',
        activity: '백업 작업 로그 확인',
        resolution: '모든 작업이 성공했습니다.',
        minutes: [10, 20],
      },
    ],
  },
  REPLACEMENT: {
    agents: [0, 1],
    items: [
      {
        title: '노후 PC 교체',
        description: '내용연수가 지난 PC를 교체한다.',
        activity: '자료 이전, 새 PC 설정',
        resolution: '교체와 자료 이전을 마쳤습니다.',
        minutes: [60, 150],
      },
      {
        title: '액세스 스위치 교체',
        description: '포트 불량이 늘어난 스위치를 교체한다.',
        activity: '설정 백업, 장비 교체, 포트별 통신 확인',
        resolution: '교체 후 모든 포트의 통신을 확인했습니다.',
        minutes: [90, 180],
      },
    ],
  },
  PREVENTIVE: {
    agents: [2, 3],
    items: [
      {
        title: '서버 보안 패치 적용',
        description: '월간 보안 패치를 적용한다.',
        activity: '패치 적용, 재시작 후 서비스 확인',
        resolution: '패치 후 모든 서비스가 정상입니다.',
        minutes: [60, 120],
      },
      {
        title: '소프트웨어 라이선스 현황 정리',
        description: '사용하지 않는 라이선스를 회수한다.',
        activity: '사용 기록 확인, 미사용 라이선스 회수',
        resolution: '미사용 라이선스를 회수했습니다.',
        minutes: [40, 90],
      },
    ],
  },
};

export const AGENT_COMMENTS = [
  '접수했습니다. 확인 후 다시 안내드리겠습니다.',
  '오늘 중으로 자리로 방문하겠습니다.',
  '원격으로 먼저 확인해 보겠습니다. PC를 켜 두어 주세요.',
];
export const REQUESTER_COMMENTS = [
  '네, 감사합니다.',
  '오후에는 자리에 있습니다.',
  '급한 건이라 빨리 부탁드립니다.',
];
export const INTERNAL_NOTES = [
  '같은 증상이 이전에도 있었음. 재발하면 교체 검토.',
  '부품 재고 확인 필요.',
  '사용자 설정 문제로 보임.',
];
export const HOLD_REASONS = [
  '부품 입고 대기',
  '요청자 부재로 방문 일정 조율 중',
  '제조사 기술지원 회신 대기',
];
export const REOPEN_REASONS = [
  '같은 증상이 다시 발생했습니다.',
  '처음에는 됐는데 재부팅하니 또 안 됩니다.',
];

/** 동료에게 물은 것과 답 */
export const FEEDBACK = [
  [
    '같은 증상을 전에 처리한 적이 있나요?',
    '네, 드라이버를 다시 설치하니 해결됐습니다. 재부팅은 두 번 해 주세요.',
  ],
  [
    '이 자리의 네트워크 포트가 어느 스위치에 물려 있는지 알 수 있을까요?',
    '본관 4층 스위치 17번 포트입니다. 케이블도 함께 확인해 주세요.',
  ],
  [
    '권한을 이대로 줘도 되는지 한번 봐 주세요.',
    '읽기 권한이면 충분해 보입니다. 쓰기는 부서장 확인 뒤에 주세요.',
  ],
  ['예비 장비로 먼저 바꿔도 될까요?', '창고에 같은 모델이 있습니다. 바꾸고 대장도 고쳐 주세요.'],
  [
    '재발이 잦은데 교체가 나을까요?',
    '보증 기간이 남아 있으니 제조사 점검을 먼저 받는 편이 좋겠습니다.',
  ],
] as const;
