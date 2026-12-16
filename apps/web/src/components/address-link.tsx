import { Link } from '@tanstack/react-router';

export const AddressLink = ({ ip }: { ip: { address: string; subnetId: number } }) => (
  <Link
    to="/network/$id"
    params={{ id: ip.subnetId }}
    search={{ address: ip.address }}
    className="font-mono font-semibold text-fg"
    translate="no"
    data-row-link
  >
    {ip.address}
  </Link>
);
