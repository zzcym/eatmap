import {
  BedDouble,
  Building2,
  Coffee,
  Landmark,
  MapPin,
  ShoppingBag,
  Utensils,
} from 'lucide-react';

const ICONS = {
  food: Utensils,
  sight: Landmark,
  place: Building2,
  shop: ShoppingBag,
  stay: BedDouble,
  other: MapPin,
};

export default function CategoryIcon({ category = 'other', variant, size = 18, ...rest }) {
  if (category === 'food' && variant === 'cafe') {
    return <Coffee size={size} {...rest} />;
  }
  const Icon = ICONS[category] || MapPin;
  return <Icon size={size} {...rest} />;
}
