/** 로그인·비밀번호 변경을 이만큼 틀리면 LOCK_MINUTES 동안 잠근다. */
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 10;
/** 관리자가 준 임시 비밀번호로 처음 로그인할 때까지의 기한 */
export const TEMPORARY_PASSWORD_HOURS = 24;

/** 서버와 화면이 함께 쓰는 오류 표. 코드마다 HTTP 상태와 두 언어 문구를 한 번만 정한다. */
export const ERRORS = {
  // 화면에서만 생기는 오류
  NETWORK: {
    status: 0,
    ko: '서버에 연결할 수 없습니다.',
    en: 'Cannot reach the server.',
  },
  PASSWORD_MISMATCH: {
    status: 0,
    ko: '새 비밀번호가 서로 다릅니다.',
    en: 'The new passwords do not match.',
  },
  // 공통
  BAD_REQUEST: {
    status: 400,
    ko: '요청을 처리할 수 없습니다.',
    en: 'The request could not be processed.',
  },
  VALIDATION_ERROR: {
    status: 400,
    ko: '입력값을 확인해 주세요.',
    en: 'Please check your input.',
  },
  FORBIDDEN: {
    status: 403,
    ko: '권한이 없습니다.',
    en: 'You do not have permission.',
  },
  NOT_FOUND: {
    status: 404,
    ko: '요청한 대상을 찾을 수 없습니다.',
    en: 'The requested item was not found.',
  },
  VERSION_CONFLICT: {
    status: 409,
    ko: '다른 사용자가 먼저 수정했습니다. 최신 내용을 확인한 뒤 다시 시도해 주세요.',
    en: 'Someone else changed this first. Check the latest version and try again.',
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    ko: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.',
    en: 'Too many requests. Please try again shortly.',
  },
  INTERNAL_ERROR: {
    status: 500,
    ko: '서버 오류가 발생했습니다.',
    en: 'A server error occurred.',
  },
  BUSY: {
    status: 503,
    ko: '지금 사용자가 많아 처리하지 못했습니다. 저장되지 않았으니 잠시 후 다시 시도해 주세요.',
    en: 'The server is busy and nothing was saved. Please try again shortly.',
  },
  DB_UNAVAILABLE: {
    status: 503,
    ko: '데이터베이스에 연결할 수 없습니다.',
    en: 'Cannot connect to the database.',
  },
  // AI 보안
  CHECK_CODE_INVALID: {
    status: 410,
    ko: '이 점검 코드는 쓸 수 없습니다. 이미 썼거나 시간이 지났습니다. 점검 프로그램을 새로 받아 주세요.',
    en: 'This check code cannot be used. It was already used or has expired. Please download the check program again.',
  },
  // 인증
  UNAUTHENTICATED: {
    status: 401,
    ko: '로그인이 필요합니다.',
    en: 'Please sign in.',
  },
  INVALID_CREDENTIALS: {
    status: 401,
    ko: `아이디 또는 비밀번호가 올바르지 않습니다. ${MAX_FAILURES}회 틀리면 ${LOCK_MINUTES}분 동안 로그인할 수 없습니다.`,
    en: `Incorrect ID or password. After ${MAX_FAILURES} failed attempts, sign-in is blocked for ${LOCK_MINUTES} minutes.`,
  },
  TEMPORARY_PASSWORD_EXPIRED: {
    status: 401,
    ko: '임시 비밀번호의 사용 기한이 지났습니다. 관리자에게 새로 받아 주세요.',
    en: 'This temporary password has expired. Ask an administrator for a new one.',
  },
  PASSWORD_CHANGE_REQUIRED: {
    status: 403,
    ko: '비밀번호를 먼저 변경해 주세요.',
    en: 'Please change your password first.',
  },
  CSRF_INVALID: {
    status: 403,
    ko: '요청을 확인할 수 없습니다. 새로고침해 주세요.',
    en: 'The request could not be verified. Please refresh the page.',
  },
  CURRENT_PASSWORD_MISMATCH: {
    status: 400,
    ko: `현재 비밀번호가 올바르지 않습니다. ${MAX_FAILURES}회 틀리면 ${LOCK_MINUTES}분 동안 변경할 수 없습니다.`,
    en: `The current password is incorrect. After ${MAX_FAILURES} failed attempts, changes are blocked for ${LOCK_MINUTES} minutes.`,
  },
  PASSWORD_UNCHANGED: {
    status: 400,
    ko: '현재 비밀번호와 다른 비밀번호를 입력해 주세요.',
    en: 'Choose a password different from the current one.',
  },
  // 계정 관리
  LOGIN_ID_TAKEN: {
    status: 409,
    ko: '이미 쓰고 있는 아이디입니다.',
    en: 'This sign-in ID is already in use.',
  },
  EMPLOYEE_HAS_ACCOUNT: {
    status: 409,
    ko: '이 직원과 연결된 계정이 이미 있습니다.',
    en: 'This employee already has an account.',
  },
  OWN_ACCOUNT: {
    status: 409,
    ko: '본인 계정의 역할·사용 여부·비밀번호는 여기서 바꿀 수 없습니다. 비밀번호는 비밀번호 변경 화면에서 바꿔 주세요.',
    en: 'You cannot change your own role, status, or password here. Use the change password screen for your password.',
  },
  // 직원 접수
  EMPLOYEE_NOT_FOUND: {
    status: 404,
    ko: '직원 대장에서 찾을 수 없는 사번입니다. 사번을 확인하거나 비워 두고 접수해 주세요.',
    en: 'This employee number is not on record. Check it, or leave it blank and submit.',
  },
  INVALID_ACCESS_CODE: {
    status: 403,
    ko: '요청번호 또는 확인코드가 올바르지 않습니다.',
    en: 'The request number or access code is incorrect.',
  },
  FORM_EXPIRED: {
    status: 400,
    ko: '접수 화면이 오래되었습니다. 다시 시도해 주세요.',
    en: 'This form has expired. Please try again.',
  },
  DUPLICATE_REQUEST: {
    status: 409,
    ko: '방금 같은 내용의 요청이 접수되었습니다. 그래도 새로 접수하려면 한 번 더 확인해 주세요.',
    en: 'The same request was just submitted. Confirm if you still want to submit a new one.',
  },
  IDENTITY_CHECK_REQUIRED: {
    status: 409,
    ko: '계정·권한 업무는 본인 확인을 기록한 뒤 처리할 수 있습니다.',
    en: 'Record an identity check before working on account or access requests.',
  },
  IDENTITY_NEEDS_EMPLOYEE: {
    status: 409,
    ko: '요청자를 직원 대장과 먼저 연결해 주세요. 전화 확인은 대장에 연락처가 있어야 합니다.',
    en: 'Link the requester to an employee record first. A callback needs a phone number on record.',
  },
  // 요청·업무
  INVALID_REFERENCE: {
    status: 400,
    ko: '선택한 항목을 찾을 수 없거나 사용할 수 없습니다.',
    en: 'A selected item does not exist or cannot be used.',
  },
  INVALID_ASSIGNEE: {
    status: 400,
    ko: '활성 상태인 IT팀 사용자에게만 배정할 수 있습니다.',
    en: 'Only active IT team members can be assigned.',
  },
  REASON_REQUIRED: {
    status: 400,
    ko: '사유를 입력해 주세요.',
    en: 'Please enter a reason.',
  },
  RESOLUTION_REQUIRED: {
    status: 400,
    ko: '조치 내용을 입력해 주세요.',
    en: 'Please enter the resolution.',
  },
  TRANSITION_NOT_ALLOWED: {
    status: 409,
    ko: '현재 상태에서는 할 수 없는 작업입니다.',
    en: 'This action is not available in the current status.',
  },
  TICKET_CLOSED: {
    status: 409,
    ko: '종결되거나 취소된 건은 바꿀 수 없습니다.',
    en: 'Closed or canceled items cannot be changed.',
  },
  WORK_LOG_NOT_ASSIGNED: {
    status: 409,
    ko: '담당자를 배정한 뒤 작업 시간을 기록할 수 있습니다.',
    en: 'Assign someone before logging work time.',
  },
  WORK_LOG_PERIOD: {
    status: 400,
    ko: '종료 시각은 시작 이후, 현재 이전이어야 하고 한 번에 24시간을 넘을 수 없습니다.',
    en: 'The end time must be after the start, not in the future, and within 24 hours.',
  },
  FILE_TYPE_NOT_ALLOWED: {
    status: 400,
    ko: '허용되지 않은 파일이거나 확장자와 내용이 다릅니다.',
    en: 'This file type is not allowed, or its content does not match its extension.',
  },
  FILE_TOO_LARGE: {
    status: 413,
    ko: '파일은 20MB까지 첨부할 수 있습니다.',
    en: 'Files can be up to 20 MB.',
  },
  UPLOAD_LIMIT: {
    status: 429,
    ko: '하루에 올릴 수 있는 첨부 크기를 넘었습니다. 내일 다시 올리거나 IT팀에 직접 전달해 주세요.',
    en: 'The daily attachment limit has been reached. Try again tomorrow or hand the file to IT directly.',
  },
  STORAGE_FULL: {
    status: 507,
    ko: '서버의 저장 공간이 부족해 첨부를 받을 수 없습니다. IT팀에 알려 주세요.',
    en: 'The server is low on storage and cannot accept attachments. Please tell IT.',
  },
  TOO_MANY_FILES: {
    status: 409,
    ko: '한 건에 파일을 10개까지 첨부할 수 있습니다.',
    en: 'Up to 10 files can be attached.',
  },
  TOO_MANY_COMMENTS: {
    status: 409,
    ko: '한 건에 남길 수 있는 답글 수를 넘었습니다. 새 요청으로 접수해 주세요.',
    en: 'This request has reached its reply limit. Please submit a new request.',
  },
  NOT_ASSIGNEE: {
    status: 409,
    ko: '이 요청의 담당자만 동료에게 물을 수 있습니다.',
    en: 'Only the assignee can ask a colleague about this request.',
  },
  FEEDBACK_NOT_VISIBLE: {
    status: 409,
    ko: '이 동료는 이 요청을 볼 수 없어 부탁할 수 없습니다.',
    en: 'This colleague cannot see this request, so they cannot be asked.',
  },
  FEEDBACK_ANSWERED: {
    status: 409,
    ko: '이미 답이 달린 부탁입니다.',
    en: 'This question already has an answer.',
  },
  TOO_MANY_FEEDBACK: {
    status: 409,
    ko: '한 건에서 동료에게 물을 수 있는 횟수를 넘었습니다.',
    en: 'This request has reached its limit of questions to colleagues.',
  },
  // 자리 배치도
  SEAT_LABEL_TAKEN: {
    status: 409,
    ko: '이 구역에 같은 이름의 자리가 있습니다.',
    en: 'This area already has a seat with that name.',
  },
  SEAT_CELL_TAKEN: {
    status: 409,
    ko: '이미 다른 자리가 있는 칸입니다.',
    en: 'Another seat is already in that spot.',
  },
  SEAT_AREA_FULL: {
    status: 409,
    ko: '이 구역에 남은 칸이 없습니다.',
    en: 'This area has no free spots left.',
  },
  // 자산·직원 대장
  ASSET_TAG_TAKEN: {
    status: 409,
    ko: '이미 등록된 자산번호입니다.',
    en: 'This asset tag is already registered.',
  },
  SERIAL_TAKEN: {
    status: 409,
    ko: '같은 제조사의 같은 시리얼 번호가 이미 등록되어 있습니다.',
    en: 'This manufacturer and serial number are already registered.',
  },
  ASSET_ALREADY_ASSIGNED: {
    status: 409,
    ko: '이미 지급된 장비입니다. 먼저 회수해 주세요.',
    en: 'This asset is already assigned. Return it first.',
  },
  ASSET_NOT_ASSIGNED: {
    status: 409,
    ko: '지급된 장비가 아닙니다.',
    en: 'This asset is not assigned.',
  },
  ASSET_NOT_AVAILABLE: {
    status: 409,
    ko: '수리 중이거나 폐기·분실된 장비는 지급할 수 없습니다.',
    en: 'Assets in repair, retired, or lost cannot be assigned.',
  },
  EMPLOYEE_NO_TAKEN: {
    status: 409,
    ko: '이미 등록된 사번입니다.',
    en: 'This employee number is already registered.',
  },
  NAME_TAKEN: {
    status: 409,
    ko: '같은 이름이 이미 있습니다.',
    en: 'This name already exists.',
  },
  IMPORT_HEADER: {
    status: 400,
    ko: 'CSV의 첫 줄에 필요한 열 이름이 없습니다. 내려받은 양식의 첫 줄을 그대로 사용해 주세요.',
    en: 'The first line of the CSV is missing required columns. Keep the header of the downloaded template.',
  },
  IMPORT_TOO_LARGE: {
    status: 400,
    ko: '한 번에 5,000줄까지 가져올 수 있습니다.',
    en: 'Up to 5,000 rows can be imported at once.',
  },
  VLAN_TAKEN: {
    status: 409,
    ko: '이미 등록된 VLAN 번호입니다.',
    en: 'This VLAN number is already registered.',
  },
  SUBNET_INVALID: {
    status: 400,
    ko: '네트워크 주소로 입력해 주세요. 예) 10.10.10.0/24',
    en: 'Enter the network address, e.g. 10.10.10.0/24.',
  },
  SUBNET_OVERLAP: {
    status: 409,
    ko: '이미 등록된 서브넷과 주소 범위가 겹칩니다.',
    en: 'This range overlaps a registered subnet.',
  },
  SUBNET_EXCLUDES_IPS: {
    status: 409,
    ko: '이미 등록된 IP가 새 범위를 벗어납니다. 먼저 해당 IP를 반납해 주세요.',
    en: 'Registered IPs fall outside the new range. Release them first.',
  },
  GATEWAY_OUTSIDE: {
    status: 400,
    ko: '게이트웨이가 서브넷 범위 안에 있지 않습니다.',
    en: 'The gateway is not inside the subnet.',
  },
  NETWORK_IN_USE: {
    status: 409,
    ko: '연결된 서브넷이나 IP가 있어 삭제할 수 없습니다.',
    en: 'Linked subnets or IPs exist, so this cannot be deleted.',
  },
  IP_TAKEN: {
    status: 409,
    ko: '이미 대장에 등록된 IP입니다. 중복 시도는 기록됩니다.',
    en: 'This IP is already in the ledger. The attempt has been recorded.',
  },
  MAC_TAKEN: {
    status: 409,
    ko: '이 MAC 주소는 다른 IP에 할당되어 있습니다. 중복 시도는 기록됩니다.',
    en: 'This MAC address is assigned to another IP. The attempt has been recorded.',
  },
  IP_NO_SUBNET: {
    status: 400,
    ko: '이 IP가 들어갈 서브넷이 대장에 없습니다. 서브넷을 먼저 등록해 주세요.',
    en: 'No registered subnet contains this IP. Register the subnet first.',
  },
  IP_NOT_USABLE: {
    status: 400,
    ko: '네트워크·브로드캐스트 주소는 할당할 수 없습니다.',
    en: 'Network and broadcast addresses cannot be assigned.',
  },
  IP_NEEDS_TARGET: {
    status: 400,
    ko: '장비·사용자·호스트명·용도 중 하나는 입력해 주세요.',
    en: 'Enter at least one of asset, user, hostname, or purpose.',
  },
} as const satisfies Record<string, { status: number; ko: string; en: string }>;

export type ErrorCode = keyof typeof ERRORS;
export const isErrorCode = (code: string): code is ErrorCode => Object.hasOwn(ERRORS, code);
