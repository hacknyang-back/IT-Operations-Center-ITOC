import type { ErrorCode } from '@itoc/shared';

/** Drizzle이 감싼 PostgreSQL 오류. 메시지는 한국어라 비교하지 않고 SQLSTATE와 제약 이름으로 구분한다. */
export function dbError(err: unknown): { code?: string; constraint?: string } {
  const cause = err instanceof Error ? err.cause : undefined;
  return cause instanceof Error ? (cause as { code?: string; constraint?: string }) : {};
}

export const FOREIGN_KEY_VIOLATION = '23503';
/** 교착(40P01)과 직렬화 실패(40001). 저장된 것이 없어 다시 실행하면 된다. */
export const RETRYABLE: ReadonlySet<string> = new Set(['40P01', '40001']);

const LOCK_NOT_AVAILABLE = '55P03';
/** 아무것도 저장되지 않았고 잠시 뒤에는 될 일. 연결을 기다리다 끝난 오류는 pg-pool이 코드 없이 문구만 준다. */
export function isBusy(err: unknown): boolean {
  const { code = '' } = dbError(err);
  if (RETRYABLE.has(code) || code === LOCK_NOT_AVAILABLE) return true;
  if (!(err instanceof Error)) return false;
  return err.message === 'timeout exceeded when trying to connect' || isBusy(err.cause);
}

/** DB가 막은 값. 미리 조회해서 막으면 동시에 저장할 때 뚫리므로, 제약 위반을 그대로 문구로 바꾼다. */
export const CONSTRAINT_ERRORS: Record<string, ErrorCode> = {
  users_login_id_unique: 'LOGIN_ID_TAKEN',
  users_employee_unique: 'EMPLOYEE_HAS_ACCOUNT',
  assets_asset_tag_unique: 'ASSET_TAG_TAKEN',
  assets_serial_unique: 'SERIAL_TAKEN',
  one_open_assignment_per_asset: 'ASSET_ALREADY_ASSIGNED',
  employees_employee_no_unique: 'EMPLOYEE_NO_TAKEN',
  ai_devices_name_unique: 'NAME_TAKEN',
  departments_code_unique: 'NAME_TAKEN',
  locations_place_unique: 'NAME_TAKEN',
  vlans_vlan_no_unique: 'VLAN_TAKEN',
  subnets_cidr_unique: 'SUBNET_OVERLAP',
  subnets_no_overlap: 'SUBNET_OVERLAP',
  subnet_covers_ips: 'SUBNET_EXCLUDES_IPS',
  ip_addresses_address_unique: 'IP_TAKEN',
  ip_mac_unique: 'MAC_TAKEN',
  ip_in_subnet: 'IP_NOT_USABLE',
  seats_label_unique: 'SEAT_LABEL_TAKEN',
  seats_cell_unique: 'SEAT_CELL_TAKEN',
};
