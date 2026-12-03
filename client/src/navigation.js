import {
  ChartNoAxesCombined,
  GraduationCap,
  LayoutDashboard,
  Network,
  UserRoundCog,
} from "lucide-react";

export const navigationItems = [
  { label: "Overview", path: "/", icon: LayoutDashboard },
  { label: "Students", path: "/students", icon: GraduationCap },
  { label: "Faculty", path: "/faculty", icon: UserRoundCog },
  { label: "Mentor assignments", path: "/mentor-assignments", icon: Network },
  { label: "Reports", path: "/reports", icon: ChartNoAxesCombined },
];
