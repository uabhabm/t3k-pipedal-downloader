export interface EmbeddedUser {
  id: number;
  username: string;
  display_name: string | null;
  is_verified: boolean;
  avatar_url: string | null;
  url: string;
}

export interface Tone {
  id: number;
  title: string;
  description: string | null;
  user: EmbeddedUser;
  created_at: string;
  updated_at: string;
  published_at?: string | null;
  gear: string;
  format?: string;
  platform?: string;
  images: string[] | null;
  is_public: boolean | null;
  links: string[] | null;
  license: string;
  sizes?: string[] | null;
  makes?: { id: number; name: string }[];
  tags?: { id: number; name: string }[];
  models_count: number;
  a1_models_count?: number;
  a2_models_count?: number;
  irs_count?: number;
  custom_models_count?: number;
  downloads_count: number;
  favorites_count: number;
  is_favorite?: boolean;
  url: string;
}

export interface Model {
  id: number;
  created_at: string;
  updated_at: string;
  user_id: number;
  model_url: string;
  name: string;
  size: string;
  tone_id: number;
  architecture_version: string | null;
  content_hash: string | null;
}

export interface PaginatedResponse<T> {
  data: T[];
  page: number;
  page_size: number;
  total: number;
  total_pages: number;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  scope?: string;
}
