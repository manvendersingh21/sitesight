import { serviceTypes, type CustomerProfile, type ServiceType } from './api';
import { useCustomerRecall } from './hooks/useSiteSightEffects';

export function CustomerRecall({ phone, onRecall }: { phone: string; onRecall?: (profile: CustomerProfile) => void }) {
  const profile = useCustomerRecall(phone, onRecall);
  if (!profile) return null;
  const latest = profile.interactions[0];
  return <div className="photo-analysis" role="status">
    <strong>Welcome back{profile.customer_name ? `, ${profile.customer_name}` : ''}.</strong>
    <p className="small">{profile.preferred_contractor_name ? `Your contractor is ${profile.preferred_contractor_name}.` : 'We have your earlier visits on file.'} You can continue without explaining it all again.</p>
    {latest && <p className="small">Last visit: {latest.service_type} — {latest.summary}</p>}
    {profile.interactions.length > 1 && <ul>{profile.interactions.slice(1, 4).map((item) => <li key={item.at}>{item.service_type}: {item.summary}</li>)}</ul>}
  </div>;
}

export function tradeFromProfile(profile: CustomerProfile): ServiceType | null {
  return serviceTypes.find((service) => service === profile.preferred_trade) ?? null;
}
