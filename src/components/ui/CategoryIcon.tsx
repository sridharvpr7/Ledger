import {
  Armchair,
  Banknote,
  BookOpen,
  Briefcase,
  Car,
  Cloud,
  Coins,
  CreditCard,
  Dumbbell,
  Film,
  Gift,
  GraduationCap,
  HeartPulse,
  Landmark,
  Lightbulb,
  Music,
  Plane,
  Repeat,
  RotateCcw,
  Shield,
  Shirt,
  ShoppingBag,
  Tag,
  Target,
  TrendingUp,
  Utensils,
  Wallet,
} from 'lucide-react';

const ICON_MAP = {
  utensils: Utensils,
  'shopping-bag': ShoppingBag,
  car: Car,
  lightbulb: Lightbulb,
  film: Film,
  shirt: Shirt,
  'book-open': BookOpen,
  dumbbell: Dumbbell,
  gift: Gift,
  'heart-pulse': HeartPulse,
  armchair: Armchair,
  plane: Plane,
  briefcase: Briefcase,
  coins: Coins,
  'trending-up': TrendingUp,
  'rotate-ccw': RotateCcw,
  landmark: Landmark,
  banknote: Banknote,
  'credit-card': CreditCard,
  shield: Shield,
  music: Music,
  cloud: Cloud,
  target: Target,
  repeat: Repeat,
  'graduation-cap': GraduationCap,
  wallet: Wallet,
  tag: Tag,
} as const;

export function CategoryIcon({
  icon,
  color = '#A791FF',
  size = 18,
  boxSize = 40,
}: {
  icon?: string;
  color?: string;
  size?: number;
  boxSize?: number;
}) {
  const Icon = (icon && icon in ICON_MAP ? ICON_MAP[icon as keyof typeof ICON_MAP] : Tag) || Tag;

  return (
    <div
      className="flex items-center justify-center shrink-0 rounded-[12px]"
      style={{
        width: boxSize,
        height: boxSize,
        backgroundColor: `${color}1F`,
        color,
      }}
    >
      <Icon size={size} />
    </div>
  );
}
