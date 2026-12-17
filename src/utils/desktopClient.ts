/**
 * 本机下载客户端 API 封装。
 * 飞书插件（https 页面）通过 http://127.0.0.1:端口 与本机客户端通信。
 * 客户端已处理 CORS + PNA 预检，这里只需带上令牌请求头。
 */

export interface DesktopFileItem {
  index: number
  name: string
  url: string
  /** 相对目录层级，形如 "Ticket001\SerialA\"，留空表示根目录 */
  folder: string
  size: number
}

export interface DesktopTaskPayload {
  name: string
  task_dir: string
  mode: 'zip' | 'individual'
  zip_name: string
  output_dir: string
  concurrency: number
  items: DesktopFileItem[]
}

export interface DesktopTaskStatus {
  id: string
  name: string
  status: 'pending' | 'running' | 'paused' | 'done' | 'failed' | 'partial' | 'cancelled'
  mode: string
  bytesTotal: number
  bytesDone: number
  speed: number
  zipPath: string
  message: string
  items: {
    index: number
    name: string
    folder: string
    size: number
    loaded: number
    status: string
    message: string
  }[]
}

export interface DesktopConfig {
  host: string
  port: number
  token: string
  outputDir: string
}

/** 构造本机服务基础地址 */
function baseUrl(cfg: DesktopConfig): string {
  const host = (cfg.host || '127.0.0.1').trim()
  return `http://${host}:${cfg.port || 11549}`
}

/** 探测本机客户端是否在线（无需令牌） */
export async function pingDesktop(cfg: DesktopConfig): Promise<{ ok: boolean; version?: string; outputDir?: string; token?: string; personalTokenConfigured?: boolean; error?: string }> {
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 3000)
    const resp = await fetch(`${baseUrl(cfg)}/api/ping`, { signal: controller.signal })
    clearTimeout(timer)
    if (!resp.ok) return { ok: false, error: `HTTP ${resp.status}` }
    const data = await resp.json()
    return { ok: !!data.ok, version: data.version, outputDir: data.outputDir, token: data.token, personalTokenConfigured: !!data.personalTokenConfigured }
  } catch (err: any) {
    return { ok: false, error: err?.name === 'AbortError' ? '连接超时' : (err?.message || '无法连接') }
  }
}

/** 下发下载任务 */
export async function submitDesktopTask(cfg: DesktopConfig, payload: DesktopTaskPayload): Promise<{ ok: boolean; taskId?: string; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local-Token': cfg.token || '' },
      body: JSON.stringify(payload)
    })
    const data = await resp.json()
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, taskId: data.taskId }
  } catch (err: any) {
    return { ok: false, error: err?.message || '下发失败' }
  }
}

/** 查询任务进度 */
export async function getDesktopTask(cfg: DesktopConfig, taskId: string): Promise<{ ok: boolean; task?: DesktopTaskStatus; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/tasks/${encodeURIComponent(taskId)}`, {
      headers: { 'X-Local-Token': cfg.token || '' }
    })
    const data = await resp.json()
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, task: data.task }
  } catch (err: any) {
    return { ok: false, error: err?.message || '查询失败' }
  }
}

/** 拉取本机客户端的全部下载任务（用于「下载记录」） */
export async function listDesktopTasks(cfg: DesktopConfig): Promise<{ ok: boolean; tasks?: any[]; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/tasks`, {
      headers: { 'X-Local-Token': cfg.token || '' }
    })
    const data = await resp.json()
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, tasks: data.tasks || [] }
  } catch (err: any) {
    return { ok: false, error: err?.message || '查询失败' }
  }
}

/** 让本机客户端重试某个任务的失败文件 */
export async function retryFailedTask(cfg: DesktopConfig, taskId: string): Promise<{ ok: boolean; retried?: number; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/tasks/${encodeURIComponent(taskId)}/retry-failed`, {
      headers: { 'X-Local-Token': cfg.token || '' }
    })
    const data = await resp.json()
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, retried: data.retried || 0 }
  } catch (err: any) {
    return { ok: false, error: err?.message || '重试失败' }
  }
}

/** 取消任务 */
/** 客户端自主换链：只下发任务描述，由客户端用登录态自行换链并下载 */
export async function submitClientSelfTask(
  cfg: DesktopConfig,
  payload: {
    baseId: string
    tableId: string
    viewId: string
    fieldIds: string[]
    recordIds: string[]
    name: string
    mode: 'zip' | 'individual'
    outputDir: string
    concurrency: number
  }
) {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/desktop-task`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local-Token': cfg.token || '' },
      body: JSON.stringify({
        baseId: payload.baseId,
        tableId: payload.tableId,
        viewId: payload.viewId,
        fieldIds: payload.fieldIds,
        recordIds: payload.recordIds,
        name: payload.name,
        task_dir: payload.name,
        mode: payload.mode,
        zip_name: payload.mode === 'zip' ? payload.name : '',
        output_dir: payload.outputDir,
        concurrency: payload.concurrency
      })
    })
    const data = await resp.json().catch(() => ({}))
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, taskId: data.taskId as string, count: (data.count as number) || 0 }
  } catch (err: any) {
    return { ok: false, error: err?.message || '任务传导失败' }
  }
}

/**
 * 方案A 秒级下载：只下发「表格 + 字段 + 记录范围」，
 * 客户端用已配置的 personal_base_token 调开放平台 API 秒级批量换链并下载。
 * 飞书端不再逐条换取直链，因此点一下即可把所有下载瞬间交给电脑端。
 */
export async function quickDownload(
  cfg: DesktopConfig,
  payload: {
    baseId: string
    tableId: string
    viewId: string
    fieldIds: string[]
    recordIds: string[]
    name: string
    mode: 'zip' | 'individual'
    outputDir: string
    concurrency: number
    fileNameType?: string
    fileNameFieldIds?: string[]
    fileNameOrderIds?: string[]
    nameDelimiter?: string
    folderClassification?: boolean
    folderLevels?: { fieldId: string }[]
    personalBaseToken?: string
  }
): Promise<{ ok: boolean; taskId?: string; count?: number; mode?: string; error?: string }> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/quick-download`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Local-Token': cfg.token || '' },
      body: JSON.stringify({
        baseId: payload.baseId,
        tableId: payload.tableId,
        viewId: payload.viewId,
        fieldIds: payload.fieldIds,
        recordIds: payload.recordIds,
        name: payload.name,
        task_dir: payload.name,
        mode: payload.mode,
        zip_name: payload.mode === 'zip' ? payload.name : '',
        output_dir: payload.outputDir,
        concurrency: payload.concurrency,
        fileNameType: payload.fileNameType || 'original',
        fileNameFieldIds: payload.fileNameFieldIds || [],
        fileNameOrderIds: payload.fileNameOrderIds || [],
        nameDelimiter: payload.nameDelimiter ?? '-',
        folderClassification: !!payload.folderClassification,
        folderLevels: payload.folderLevels || [],
        personalBaseToken: payload.personalBaseToken || ''
      })
    })
    const data = await resp.json().catch(() => ({}))
    if (!resp.ok || !data.ok) return { ok: false, error: data.error || `HTTP ${resp.status}` }
    return { ok: true, taskId: data.taskId as string, count: (data.count as number) || 0, mode: data.mode }
  } catch (err: any) {
    return { ok: false, error: err?.message || '秒级任务传导失败' }
  }
}

/** 向已创建的任务追加一批文件（分批流水线用） */
export async function appendDesktopTask(
  cfg: DesktopConfig,
  taskId: string,
  items: { index: number; name: string; url: string; folder: string; size: number }[],
  final: boolean
) {
  const res = await fetch(`${baseUrl(cfg)}/api/tasks/${taskId}/append`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Local-Token': cfg.token || ''
    },
    body: JSON.stringify({ items, final })
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || `追加批次失败（HTTP ${res.status}）`)
  return data as { ok: boolean; added: number; total: number; finalized: boolean }
}

export async function cancelDesktopTask(cfg: DesktopConfig, taskId: string): Promise<boolean> {
  try {
    const resp = await fetch(`${baseUrl(cfg)}/api/tasks/${encodeURIComponent(taskId)}/cancel`, {
      method: 'POST',
      headers: { 'X-Local-Token': cfg.token || '' }
    })
    const data = await resp.json()
    return resp.ok && !!data.ok
  } catch {
    return false
  }
}
