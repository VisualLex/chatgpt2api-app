export type TabId = 'overview' | 'accounts' | 'api' | 'image' | 'history' | 'advanced' | 'settings'

export interface TaskFile {
  id: string
  role?: string
  mimeType?: string
}

export interface Task {
  id: string
  type: string
  status: string
  summary?: string
  createdAt?: string
  startedAt?: string
  finishedAt?: string
  progress?: { processed?: number; total?: number; errorCount?: number }
  result?: Record<string, any>
  error?: string
  files?: TaskFile[]
  params?: Record<string, any>
}

export interface AccountItem extends Record<string, any> {
  ref?: string
  email?: string
  name?: string
  type?: string
  plan?: string
  status?: string
  quota?: number
  image_quota?: number
  quota_check_failed?: boolean
}

export interface CredentialItem {
  id: string
  email?: string
  state?: string
  lastError?: string
}

export interface UserKeyItem {
  id?: string | number
  name?: string
  key?: string
  enabled?: boolean
  created_at?: string
}

export interface RuntimeStatus {
  phase: string
  message?: string
  error?: string
  baseUrl?: string
  apiBaseUrl?: string
  dataDir?: string
  logFile?: string
  logs?: string
  [key: string]: unknown
}

export interface HealthData {
  baseUrl?: string
  status?: string
  healthy?: boolean
  version?: string
  /** Account pool summary: total, active, limited, abnormal, disabled, total_quota, total_success, total_fail. */
  accounts?: Record<string, unknown>
  [key: string]: unknown
}

export type StatusKind = 'success' | 'warning' | 'danger' | 'neutral' | 'info'