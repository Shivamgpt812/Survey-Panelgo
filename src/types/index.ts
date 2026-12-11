export interface User {
  id: string;
  name: string;
  email: string;
  phone?: string;
  password?: string;
  role: "user" | "admin" | "subadmin" | "panelist";
  isActive?: boolean;
  points: number;
  surveysCompleted: number;
  memberSince: string;
  avatar?: string;
  panelType?: 'b2b' | 'b2c' | 'patients-carers' | 'healthcare-professionals' | 'general' | string;
  isVerified?: boolean;
  onboardingCompleted?: boolean;
  employmentStatus?: string;
  industry?: string;
  roleTitle?: string;
  department?: string;
  country?: string;
  revenue?: string;
  area?: string;
  city?: string;
  pincode?: string;
  rewardsRedeemed?: number;
  lastRedemption?: string;
}

export interface PreScreenerQuestion {
  id: string;
  question: string;
  type: "text" | "number" | "boolean" | "mcq";
  condition: "equals" | "greater_than" | "less_than" | "not_equals";
  value: string | number | boolean | string[]; // string[] for MCQ options
  correctAnswer?: string; // For MCQ correct answer
}

export interface CountryLink {
  countryCode: string;
  link: string;
}

export interface Survey {
  id: string;
  title: string;
  description: string;
  link?: string;
  countryLinks?: CountryLink[];
  isExternal: boolean;
  pointsReward: number;
  timeEstimate: number;
  loi?: number;
  incidenceRatio?: number;
  quota?: number;
  completesCount?: number;
  pid?: string;
  status: "active" | "inactive";
  visibility?: "all" | "vendors_only" | "panelist_only";
  assignedPanelists?: string[];
  strictIpCheck?: boolean;
  strictUidCheck?: boolean;
  allowedCountries?: string[];
  category: string;
  difficulty: "easy" | "medium" | "hard";
  targetPanel?: 'all' | 'b2b' | 'b2c' | 'patients-carers' | 'healthcare-professionals' | string;
  targetRole?: string;
  targetIndustry?: string;
  targetEmploymentStatus?: string;
  targetCountry?: string;
  isNew?: boolean;
  isPopular?: boolean;
  preScreener: PreScreenerQuestion[];
  questions?: Question[];
}

export interface Question {
  id: string;
  surveyId: string;
  type: "mcq" | "text" | "rating";
  question: string;
  options?: string[];
  required?: boolean;
}

export interface Reward {
  id: string;
  name: string;
  description: string;
  pointsCost: number;
  image?: string;
  category: "giftcard" | "cash" | "product";
  inStock: boolean;
}

export interface Answer {
  questionId: string;
  value: string | number;
}

export interface PreScreenerAnswer {
  questionId: string;
  value: string | number | boolean;
}

export interface AuthState {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
}

export interface VendorAssignedSurvey {
  surveyId: string;
  pid?: string;
  assignedAt?: string;
}

export interface Vendor {
  id: string;
  name: string;
  redirectLinks: {
    complete: string;
    terminate: string;
    quotaFull: string;
    securityTerminated?: string;
  };
  createdBy?: string;
  createdByName?: string;
  assignedSurveys?: VendorAssignedSurvey[];
}

export interface SubAdminStats {
  vendorCount: number;
  assignedSurveyCount: number;
  totalRedirects: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  securityTerminated: number;
}

export interface SubAdminAccount extends User {
  stats?: SubAdminStats;
}

export interface PanelistStats {
  assignedSurveyCount: number;
  totalAttempts: number;
  completes: number;
  terminates: number;
  quotaFull: number;
  securityTerminated: number;
}

export interface PanelistAccount extends User {
  stats?: PanelistStats;
}

export interface SurveyResponseRecord {
  id: string;
  surveyId: string;
  vendorId?: string;
  userId?: string;
  status: "complete" | "terminate" | "quota_full";
  timestamp: string;
  preScreenerAnswers?: PreScreenerAnswer[];
}

export interface ActivityLogEntry {
  id: string;
  message: string;
  type: "success" | "info" | "warning" | "error";
  timestamp: string;
  metadata?: Record<string, unknown>;
}
