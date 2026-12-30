/** The 64 districts. `name` is the value the API stores (English), so every farm of a district lands in one ranking. */
import type { MessageKey } from '../i18n/messages.ts';

export interface District {
  name: string;
  division: string;
  labelKey: MessageKey;
}

export const DISTRICTS: readonly District[] = [
  { name: 'Bagerhat', division: 'Khulna', labelKey: 'district.bagerhat' },
  { name: 'Bandarban', division: 'Chattogram', labelKey: 'district.bandarban' },
  { name: 'Barguna', division: 'Barishal', labelKey: 'district.barguna' },
  { name: 'Barishal', division: 'Barishal', labelKey: 'district.barishal' },
  { name: 'Bhola', division: 'Barishal', labelKey: 'district.bhola' },
  { name: 'Bogura', division: 'Rajshahi', labelKey: 'district.bogura' },
  { name: 'Brahmanbaria', division: 'Chattogram', labelKey: 'district.brahmanbaria' },
  { name: 'Chandpur', division: 'Chattogram', labelKey: 'district.chandpur' },
  { name: 'Chapainawabganj', division: 'Rajshahi', labelKey: 'district.chapainawabganj' },
  { name: 'Chattogram', division: 'Chattogram', labelKey: 'district.chattogram' },
  { name: 'Chuadanga', division: 'Khulna', labelKey: 'district.chuadanga' },
  { name: "Cox's Bazar", division: 'Chattogram', labelKey: 'district.coxsBazar' },
  { name: 'Cumilla', division: 'Chattogram', labelKey: 'district.cumilla' },
  { name: 'Dhaka', division: 'Dhaka', labelKey: 'district.dhaka' },
  { name: 'Dinajpur', division: 'Rangpur', labelKey: 'district.dinajpur' },
  { name: 'Faridpur', division: 'Dhaka', labelKey: 'district.faridpur' },
  { name: 'Feni', division: 'Chattogram', labelKey: 'district.feni' },
  { name: 'Gaibandha', division: 'Rangpur', labelKey: 'district.gaibandha' },
  { name: 'Gazipur', division: 'Dhaka', labelKey: 'district.gazipur' },
  { name: 'Gopalganj', division: 'Dhaka', labelKey: 'district.gopalganj' },
  { name: 'Habiganj', division: 'Sylhet', labelKey: 'district.habiganj' },
  { name: 'Jamalpur', division: 'Mymensingh', labelKey: 'district.jamalpur' },
  { name: 'Jashore', division: 'Khulna', labelKey: 'district.jashore' },
  { name: 'Jhalokati', division: 'Barishal', labelKey: 'district.jhalokati' },
  { name: 'Jhenaidah', division: 'Khulna', labelKey: 'district.jhenaidah' },
  { name: 'Joypurhat', division: 'Rajshahi', labelKey: 'district.joypurhat' },
  { name: 'Khagrachhari', division: 'Chattogram', labelKey: 'district.khagrachhari' },
  { name: 'Khulna', division: 'Khulna', labelKey: 'district.khulna' },
  { name: 'Kishoreganj', division: 'Dhaka', labelKey: 'district.kishoreganj' },
  { name: 'Kurigram', division: 'Rangpur', labelKey: 'district.kurigram' },
  { name: 'Kushtia', division: 'Khulna', labelKey: 'district.kushtia' },
  { name: 'Lakshmipur', division: 'Chattogram', labelKey: 'district.lakshmipur' },
  { name: 'Lalmonirhat', division: 'Rangpur', labelKey: 'district.lalmonirhat' },
  { name: 'Madaripur', division: 'Dhaka', labelKey: 'district.madaripur' },
  { name: 'Magura', division: 'Khulna', labelKey: 'district.magura' },
  { name: 'Manikganj', division: 'Dhaka', labelKey: 'district.manikganj' },
  { name: 'Meherpur', division: 'Khulna', labelKey: 'district.meherpur' },
  { name: 'Moulvibazar', division: 'Sylhet', labelKey: 'district.moulvibazar' },
  { name: 'Munshiganj', division: 'Dhaka', labelKey: 'district.munshiganj' },
  { name: 'Mymensingh', division: 'Mymensingh', labelKey: 'district.mymensingh' },
  { name: 'Naogaon', division: 'Rajshahi', labelKey: 'district.naogaon' },
  { name: 'Narail', division: 'Khulna', labelKey: 'district.narail' },
  { name: 'Narayanganj', division: 'Dhaka', labelKey: 'district.narayanganj' },
  { name: 'Narsingdi', division: 'Dhaka', labelKey: 'district.narsingdi' },
  { name: 'Natore', division: 'Rajshahi', labelKey: 'district.natore' },
  { name: 'Netrokona', division: 'Mymensingh', labelKey: 'district.netrokona' },
  { name: 'Nilphamari', division: 'Rangpur', labelKey: 'district.nilphamari' },
  { name: 'Noakhali', division: 'Chattogram', labelKey: 'district.noakhali' },
  { name: 'Pabna', division: 'Rajshahi', labelKey: 'district.pabna' },
  { name: 'Panchagarh', division: 'Rangpur', labelKey: 'district.panchagarh' },
  { name: 'Patuakhali', division: 'Barishal', labelKey: 'district.patuakhali' },
  { name: 'Pirojpur', division: 'Barishal', labelKey: 'district.pirojpur' },
  { name: 'Rajbari', division: 'Dhaka', labelKey: 'district.rajbari' },
  { name: 'Rajshahi', division: 'Rajshahi', labelKey: 'district.rajshahi' },
  { name: 'Rangamati', division: 'Chattogram', labelKey: 'district.rangamati' },
  { name: 'Rangpur', division: 'Rangpur', labelKey: 'district.rangpur' },
  { name: 'Satkhira', division: 'Khulna', labelKey: 'district.satkhira' },
  { name: 'Shariatpur', division: 'Dhaka', labelKey: 'district.shariatpur' },
  { name: 'Sherpur', division: 'Mymensingh', labelKey: 'district.sherpur' },
  { name: 'Sirajganj', division: 'Rajshahi', labelKey: 'district.sirajganj' },
  { name: 'Sunamganj', division: 'Sylhet', labelKey: 'district.sunamganj' },
  { name: 'Sylhet', division: 'Sylhet', labelKey: 'district.sylhet' },
  { name: 'Tangail', division: 'Dhaka', labelKey: 'district.tangail' },
  { name: 'Thakurgaon', division: 'Rangpur', labelKey: 'district.thakurgaon' },
];

const norm = (value: string) => value.trim().toLowerCase();

export const districtByName = (name: string | null): District | undefined =>
  name === null ? undefined : DISTRICTS.find((d) => norm(d.name) === norm(name));
