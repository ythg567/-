import { useEffect, useMemo, useRef, useState } from 'react'
import { bitable } from '@lark-base-open/js-sdk'
import {
  useBitable,
  IFieldMeta,
  IViewMeta,
  isAttachmentField,
  SUPPORT_TEXT_TYPES,
  FieldType,
  sortByOrder
} from './hooks/useBitable'
import { usePresets, FormState, defaultForm } from './hooks/usePresets'
import { AttachmentDownloader, DownloadConfig } from './utils/download'
import { sanitizeFileName } from './utils/fileName'
import { saveAs } from 'file-saver'
import {
  DesktopConfig,
  pingDesktop,
  submitDesktopTask,
  appendDesktopTask,
  submitClientSelfTask,
  quickDownload,
  getDesktopTask,
  cancelDesktopTask,
  listDesktopTasks,
  retryFailedTask
} from './utils/desktopClient'

/** 本机客户端安装包下载页（独立页面，飞书 webview 无法直接下载 exe，故跳转到页面再点） */
const DESKTOP_CLIENT_DOWNLOAD_URL = 'https://ythg567.github.io/-/download.html'
/** 备用直链（浏览器打开） */
const DESKTOP_CLIENT_DOWNLOAD_ALT =
  'https://ythg567.github.io/-/downloads/FeishuDownloader.exe'

// Inline SVG icons (no extra dependency)
const Icons = {
  cloudDownload: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M19.35 10.04A7.49 7.49 0 0012 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 000 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z" />
    </svg>
  ),
  person: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
    </svg>
  ),
  flag: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6h-5.6z" />
    </svg>
  ),
  info: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
    </svg>
  ),
  help: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z" />
    </svg>
  ),
  refresh: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M17.65 6.35A7.958 7.958 0 0012 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08A5.99 5.99 0 0112 18c-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
    </svg>
  ),
  save: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M17 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z" />
    </svg>
  ),
  edit: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a.996.996 0 000-1.41l-2.34-2.34a.996.996 0 00-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
    </svg>
  ),
  download2: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
    </svg>
  ),
  upload: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M9 16h6v-6h4l-7-7-7 7h4v6zm-4 2h14v2H5v-2z" />
    </svg>
  ),
  delete: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
    </svg>
  ),
  close: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z" />
    </svg>
  ),
  drag: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </svg>
  ),
  plus: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z" />
    </svg>
  ),
  arrowUp: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M7.41 15.41L12 10.83l4.59 4.58L18 14l-6-6-6 6z" />
    </svg>
  ),
  arrowDown: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M7.41 8.59L12 13.17l4.59-4.58L18 10l-6 6-6-6z" />
    </svg>
  ),
  copy: (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">
      <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z" />
    </svg>
  ),
  card: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M20 4H4c-1.11 0-1.99.89-1.99 2L2 18c0 1.11.89 2 2 2h16c1.11 0 2-.89 2-2V6c0-1.11-.89-2-2-2zm0 14H4v-6h16v6zm0-10H4V6h16v2z" />
    </svg>
  ),
  qrcode: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M3 11h8V3H3v8zm2-6h4v4H5V5zM3 21h8v-8H3v8zm2-6h4v4H5v-4zM13 3v8h8V3h-8zm6 6h-4V5h4v4zM13 13h2v2h-2zM15 15h2v2h-2zM13 17h2v2h-2zM17 13h2v2h-2zM19 15h2v2h-2zM17 17h2v2h-2zM15 19h2v2h-2zM19 19h2v2h-2z" />
    </svg>
  ),
  minus: (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M19 13H5v-2h14v2z" />
    </svg>
  )
}

type Tab = 'download' | 'my'

type FileItemStatus = 'pending' | 'downloading' | 'success' | 'failed' | 'cancelled'
interface FileItem {
  index: number
  name: string
  size: number
  loaded: number
  status: FileItemStatus
  message?: string
}

function formatBytes(bytes: number): string {
  if (bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  return `${(bytes / Math.pow(1024, i)).toFixed(i === 0 ? 0 : 2)}${units[i]}`
}

function formatSpeed(bps: number): string {
  return `${formatBytes(bps)}/s`
}

function formatSeconds(sec: number): string {
  if (!isFinite(sec) || sec <= 0) return '--'
  if (sec < 60) return `${Math.ceil(sec)}秒`
  const m = Math.floor(sec / 60)
  const s = Math.ceil(sec % 60)
  return `${m}分${s}秒`
}

function Info({ tip }: { tip: string }) {
  return (
    <span className="info-icon" title={tip}>
      {Icons.info}
    </span>
  )
}

/** Green switch matching screenshot */
function Switch({
  checked,
  onChange
}: {
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="switch">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="slider" />
    </label>
  )
}

/** Green checkbox matching screenshot */
function Checkbox({
  checked,
  onChange,
  children
}: {
  checked: boolean
  onChange: (v: boolean) => void
  children?: React.ReactNode
}) {
  return (
    <label className="checkbox-row" onClick={() => onChange(!checked)}>
      <span className={`checkbox ${checked ? 'checked' : ''}`}>{checked ? Icons.check : null}</span>
      {children && <span className="checkbox-label">{children}</span>}
    </label>
  )
}

/** Tag multi-select: show selected as removable tags + dropdown to add more */
function TagSelector({
  options,
  selected,
  onChange,
  placeholder,
  emptyText
}: {
  options: IFieldMeta[]
  selected: string[]
  onChange: (ids: string[]) => void
  placeholder?: string
  emptyText?: string
}) {
  const available = options.filter((o) => !selected.includes(o.id))
  const handleSelect = (id: string) => {
    if (!id) return
    onChange([...selected, id])
  }
  const handleRemove = (id: string) => {
    onChange(selected.filter((s) => s !== id))
  }
  return (
    <div className="tag-selector">
      <div className="tag-box">
        {selected.length === 0 && <span className="tag-placeholder">{placeholder || '请选择'}</span>}
        {selected.map((id) => {
          const item = options.find((o) => o.id === id)
          if (!item) return null
          return (
            <span key={id} className="tag">
              {item.name}
              <button type="button" className="tag-remove" onClick={() => handleRemove(id)}>
                {Icons.close}
              </button>
            </span>
          )
        })}
      </div>
      <select
        className="tag-add"
        value=""
        onChange={(e) => handleSelect(e.target.value)}
        disabled={available.length === 0}
      >
        <option value="">{available.length === 0 ? emptyText || '无更多选项' : '+ 添加'}</option>
        {available.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </div>
  )
}

export default function App() {
  const {
    loading,
    error,
    tableInfoList,
    selection,
    getTableInfo,
    fetchRecords,
    getSelectedRecordIds,
    getCellString,
    getAttachmentUrl,
    getCellValue,
    setCellValue,
    checkDownloadPermission,
    showToast
  } = useBitable()

  const [activeTab, setActiveTab] = useState<Tab>('download')
  // 下载记录：从本机客户端拉取历史任务
  const [downloadRecords, setDownloadRecords] = useState<any[]>([])
  const [recordsLoading, setRecordsLoading] = useState(false)
  const [form, setForm] = useState<FormState>(defaultForm)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const {
    presets,
    selectedId,
    storageAvailable,
    setSelectedId,
    saveNew,
    overwrite,
    remove,
    loadPreset,
    importFromJson,
    exportJson
  } = usePresets(form)

  const [isDownloading, setIsDownloading] = useState(false)
  const [progressOpen, setProgressOpen] = useState(false)
  /** 弹窗模式：下载 / 导出 IDM 链接 */
  const [progressMode, setProgressMode] = useState<'download' | 'export'>('download')
  /** 下载工具对比浮层（点击「下载工具」旁的 ? 才展开） */
  const [toolHelpOpen, setToolHelpOpen] = useState(false)
  /** 当前正在运行/最近完成的下载器实例，用于「取消」 */
  const activeDownloaderRef = useRef<AttachmentDownloader | null>(null)
  /** 保留最近一次下载器实例（finished 后仍在），供失败项单独重试复用缓存 */
  const retryDownloaderRef = useRef<AttachmentDownloader | null>(null)
  /** 本机客户端模式下用于下载完成后写回标记字段的下载器实例 */
  const downloaderRefForMark = useRef<AttachmentDownloader | null>(null)
  /** 本机客户端模式：文件序号 -> 记录 ID 映射，供完成后按成功文件写标记 */
  const desktopIndexToRecordRef = useRef<Map<number, string>>(new Map())
  /** 用户是否点击了取消 */
  const cancelledRef = useRef(false)
  /** 本机客户端当前任务 id 与轮询定时器 */
  const desktopTaskIdRef = useRef<string | null>(null)

  // 自动获取当前多维表格授权码（PersonalBaseToken）：插件运行在表格内，
  // 表格打开即自动读取，无需手动复制；且天然按当前表格取值（一表一码）。
  const [personalBaseToken, setPersonalBaseToken] = useState('')
  const personalTokenErrRef = useRef('')
  const fetchPersonalBaseToken = async (): Promise<string> => {
    try {
      const bridge: any = (bitable as any)?.bridge
      if (!bridge?.getPersonalBaseToken) {
        personalTokenErrRef.current = '当前飞书环境不支持自动获取授权码'
        return ''
      }
      const raw: any = await Promise.race([
        bridge.getPersonalBaseToken(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('获取授权码超时')), 6000))
      ])
      const t = typeof raw === 'string' ? raw : (raw && (raw.personalBaseToken || raw.token)) || ''
      if (t) {
        personalTokenErrRef.current = ''
        setPersonalBaseToken(t)
        return String(t)
      }
      personalTokenErrRef.current = '授权码为空（需表格所有者/可管理权限）'
    } catch (e: any) {
      personalTokenErrRef.current = e?.message || '获取授权码失败'
    }
    return ''
  }
  useEffect(() => {
    void fetchPersonalBaseToken()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  const desktopTimerRef = useRef<number | null>(null)
  /** 本机客户端下载阶段：preparing=插件内换直链中 / downloading=客户端下载中 / null=非桌面模式 */
  const [desktopPhase, setDesktopPhase] = useState<'preparing' | 'downloading' | null>(null)
  /** 本机客户端连接状态：idle=未测试 / testing=测试中 / ok=已连接 / fail=失败 */
  const [desktopConnState, setDesktopConnState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle')
  const [desktopConnMsg, setDesktopConnMsg] = useState('')
  /** 准备阶段进度：已获取直链数 / 总数（换直链是逐条 JSBridge 调用，量大时耗时） */
  const [prepareProgress, setPrepareProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  /** 本机客户端配置（从表单实时生成） */
  const desktopCfg = useMemo<DesktopConfig>(
    () => ({
      host: form.desktopHost || '127.0.0.1',
      port: form.desktopPort || 11549,
      token: form.desktopToken || '',
      outputDir: form.desktopOutputDir || ''
    }),
    [form.desktopHost, form.desktopPort, form.desktopToken, form.desktopOutputDir]
  )

  /** 重进飞书页面时续接上次的客户端任务：下载由本机客户端独立执行，
   *  离开页面只中断「查看进度」。凭持久化 taskId 重挂轮询即可恢复。 */
  useEffect(() => {
    let tid: string | null = null
    try { tid = localStorage.getItem('feishu_desktop_active_task') } catch {}
    if (!tid) return
    desktopTaskIdRef.current = tid
    setIsDownloading(true)
    setDesktopPhase('downloading')
    pollDesktopTask(desktopCfg, tid)
    showToast('已续接上次的下载任务进度（下载在本机客户端持续进行）', 'info')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 从本机客户端拉取下载记录；切到「我的-下载记录」或点击刷新时调用 */
  const loadDownloadRecords = async () => {
    setRecordsLoading(true)
    const r = await listDesktopTasks(desktopCfg)
    if (r.ok) setDownloadRecords(r.tasks || [])
    else showToast(`读取下载记录失败：${r.error || '未知错误'}`, 'warning')
    setRecordsLoading(false)
  }

  /** 在客户端重试某个任务的失败文件 */
  const handleRetryTaskFailed = async (taskId: string) => {
    const r = await retryFailedTask(desktopCfg, taskId)
    if (r.ok) {
      showToast(`已重新下载 ${r.retried} 个失败文件（在电脑端客户端查看进度）`, 'success')
      setTimeout(loadDownloadRecords, 1500)
    } else {
      showToast(`重试失败：${r.error || '未知错误'}`, 'warning')
    }
  }

  // ef2 导出「确认预览」弹窗相关状态
  const [previewOpen, setPreviewOpen] = useState(false)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewData, setPreviewData] = useState<{
    totalRecords: number
    totalFiles: number
    duplicateWarnings: number
    preview: { folder: string; files: string[] }[]
  } | null>(null)
  const previewDownloaderRef = useRef<AttachmentDownloader | null>(null)
  const previewCtxRef = useRef<{ selectedRecordIds?: string[]; scopeText: string }>({ scopeText: '' })

  // ===== 管理员入口 & 全局关闭开关（kill switch）=====
  const [adminLoginOpen, setAdminLoginOpen] = useState(false)
  const [adminPanelOpen, setAdminPanelOpen] = useState(false)
  const [adminAccount, setAdminAccount] = useState('')
  const [adminPassword, setAdminPassword] = useState('')
  const [adminError, setAdminError] = useState('')
  const [pluginDisabled, setPluginDisabled] = useState(false)
  const [killBusy, setKillBusy] = useState(false)
  const [ghToken, setGhToken] = useState<string>(() => {
    try {
      return localStorage.getItem('feishu_kill_token') || ''
    } catch {
      return ''
    }
  })
  const [tokenInput, setTokenInput] = useState('')
  const versionClicks = useRef(0)

  // 启动时拉取 kill.json：若被管理员全局关闭，则锁定界面
  useEffect(() => {
    let alive = true
    fetch('kill.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (alive && d && d.disabled) setPluginDisabled(true)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  const handleVersionClick = () => {
    versionClicks.current += 1
    if (versionClicks.current >= 5) {
      versionClicks.current = 0
      setAdminLoginOpen(true)
    }
  }

  const handleAdminLogin = () => {
    if (adminAccount.trim() === 'ythg' && adminPassword === '2510944517') {
      setAdminError('')
      setAdminLoginOpen(false)
      setAdminPanelOpen(true)
    } else {
      setAdminError('账号或密码错误')
    }
  }

  // 通过 GitHub API 更新 gh-pages 上的 kill.json，实现「所有实例」统一关闭/启用
  const updateKillFile = async (disabled: boolean) => {
    const token = tokenInput.trim() || ghToken
    if (!token) {
      await showToast('请先在管理面板填入 GitHub Token（用于写入 kill.json 实现全局开关）', 'warning')
      return
    }
    setKillBusy(true)
    try {
      const repo = 'ythg567/-'
      const apiBase = `https://api.github.com/repos/${repo}/contents/kill.json`
      const getRes = await fetch(`${apiBase}?ref=gh-pages`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' }
      })
      if (!getRes.ok) throw new Error('读取 kill.json 失败: ' + getRes.status)
      const getData = await getRes.json()
      const content = btoa(unescape(encodeURIComponent(JSON.stringify({ disabled, updatedAt: Date.now() }))))
      const putRes = await fetch(apiBase, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/vnd.github+json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: disabled ? 'disable plugin' : 'enable plugin',
          content,
          sha: getData.sha
        })
      })
      if (!putRes.ok) throw new Error('写入 kill.json 失败: ' + putRes.status)
      try {
        localStorage.setItem('feishu_kill_token', token)
      } catch {
        /* ignore */
      }
      setGhToken(token)
      setPluginDisabled(disabled)
      await showToast(
        disabled ? '插件已全局关闭，所有实例将不可用' : '插件已重新启用',
        'success'
      )
      setAdminPanelOpen(false)
    } catch (e: any) {
      await showToast(
        '操作失败：' + (e?.message || '未知错误') + '（也可仅本地关闭，不影响其他设备）',
        'warning'
      )
    } finally {
      setKillBusy(false)
    }
  }

  const [fileItems, setFileItems] = useState<Map<number, FileItem>>(new Map())
  const [totalFiles, setTotalFiles] = useState(0)
  const [totalBytes, setTotalBytes] = useState(0)
  const [startTime, setStartTime] = useState<number | null>(null)
  const [packagingPercent, setPackagingPercent] = useState(0)
  const [isPackaging, setIsPackaging] = useState(false)
  const [detailTab, setDetailTab] = useState<'all' | 'running' | 'failed'>('all')
  const [downloadLog, setDownloadLog] = useState<string[]>([])

  // Membership mock state
  const [memberInfo] = useState(() => {
    const chars = '0123456789ABCDEF'
    const id =
      'FM-' +
      Array.from({ length: 32 }, () => chars[Math.floor(Math.random() * chars.length)]).join('')
    const trialEnd = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    return {
      id,
      trialEnd,
      used: 0,
      total: 1000,
      status: '生效中' as const
    }
  })

  useEffect(() => {
    if (!storageAvailable) {
      showToast('当前环境无法持久化预设，配置仅在本次会话有效', 'warning')
    }
  }, [storageAvailable, showToast])

  const activeTable = useMemo(
    () => (form.tableId ? getTableInfo(form.tableId) : null),
    [form.tableId, getTableInfo]
  )

  const views = useMemo<IViewMeta[]>(() => activeTable?.viewMetaList || [], [activeTable])
  // 按当前视图的字段列显示顺序排序下拉框选项（保持一致于表格列顺序）
  const viewFieldOrder = useMemo<string[] | null>(
    () => (form.viewId ? (activeTable?.viewFieldOrders?.[form.viewId] as string[] | undefined) || null : null),
    [activeTable, form.viewId]
  )
  const fields = useMemo<IFieldMeta[]>(() => {
    const list = activeTable?.fieldMetaList || []
    if (!viewFieldOrder || viewFieldOrder.length === 0) return list
    return sortByOrder(list, viewFieldOrder.map((id) => ({ id })))
  }, [activeTable, viewFieldOrder])
  const fieldMap = useMemo(() => {
    const map = new Map<string, string>()
    for (const f of fields) map.set(f.id, f.name)
    return map
  }, [fields])

  const attachmentFields = useMemo(
    () => fields.filter((f) => isAttachmentField(f, tableInfoList)),
    [fields, tableInfoList]
  )
  const textFields = useMemo(
    () => fields.filter((f) => SUPPORT_TEXT_TYPES.includes(f.type)),
    [fields]
  )
  const urlFields = useMemo(
    () => fields.filter((f) => f.type === FieldType.Text || f.type === FieldType.Url),
    [fields]
  )
  // 公式字段（下载来源之一：返回附件的公式）
  const formulaFields = useMemo(
    () => fields.filter((f) => f.type === FieldType.Formula),
    [fields]
  )
  // 可作为「下载后标记」的字段：勾选框 / 文本
  const markFields = useMemo(
    () => fields.filter((f) => f.type === FieldType.Checkbox || f.type === FieldType.Text),
    [fields]
  )
  const allExportableFields = useMemo(
    () => fields.filter((f) => f.type !== FieldType.Attachment),
    [fields]
  )

  // Auto select defaults when table changes
  useEffect(() => {
    if (!activeTable) return

    setForm((prev) => {
      const next = { ...prev }
      const viewExists = views.some((v) => v.id === prev.viewId)
      if (!viewExists) {
        next.viewId =
          selection.viewId && views.some((v) => v.id === selection.viewId)
            ? selection.viewId
            : views[0]?.id || ''
      }
      if (attachmentFields.length > 0 && prev.attachmentFieldIds.length === 0) {
        next.attachmentFieldIds = attachmentFields.map((f) => f.id)
      }
      return next
    })
  }, [activeTable, views, attachmentFields, selection.viewId])

  useEffect(() => {
    if (selection.tableId) {
      setForm((prev) => ({ ...prev, tableId: selection.tableId || '' }))
    }
  }, [selection.tableId])

  const updateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  const handleAttachmentChange = (ids: string[]) => {
    updateForm('attachmentFieldIds', ids)
  }

  const handleNameFieldChange = (ids: string[]) => {
    setForm((prev) => {
      const prevOrder = prev.fileNameOrderIds
      const added = ids.filter((id) => !prev.fileNameFieldIds.includes(id))
      const removed = prev.fileNameFieldIds.filter((id) => !ids.includes(id))
      const nextOrder = prevOrder.filter((id) => !removed.includes(id)).concat(added)
      return { ...prev, fileNameFieldIds: ids, fileNameOrderIds: nextOrder }
    })
  }

  const handleExportFieldChange = (ids: string[]) => {
    updateForm('exportFieldIds', ids)
  }

  const handleFolderLevelChange = (index: number, fieldId: string) => {
    setForm((prev) => {
      const next = [...prev.folderLevels]
      next[index] = { fieldId }
      return { ...prev, folderLevels: next }
    })
  }

  const handleAddFolderLevel = () => {
    setForm((prev) => ({
      ...prev,
      folderLevels: [
        ...prev.folderLevels,
        { fieldId: '', id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }
      ]
    }))
  }

  const handleRemoveFolderLevel = (index: number) => {
    setForm((prev) => ({
      ...prev,
      folderLevels: prev.folderLevels.filter((_, i) => i !== index)
    }))
  }

  const handleMoveFolderLevel = (index: number, direction: -1 | 1) => {
    const target = index + direction
    if (target < 0 || target >= form.folderLevels.length) return
    setForm((prev) => {
      const next = [...prev.folderLevels]
      const tmp = next[index]
      next[index] = next[target]
      next[target] = tmp
      return { ...prev, folderLevels: next }
    })
    showToast(direction === -1 ? '已上移一层' : '已下移一层', 'success')
  }

  const handlePresetSelect = (id: string) => {
    setSelectedId(id)
    if (!id) return
    const saved = loadPreset(id)
    if (saved) {
      setForm(saved)
      showToast('已加载预设配置', 'info')
    }
  }

  const handleSaveNewPreset = () => {
    try {
      const name = window.prompt('请输入新预设名称：', `预设 ${presets.length + 1}`)
      if (!name || !name.trim()) return
      saveNew(name.trim())
      const msg = storageAvailable
        ? '已保存为新预设'
        : '已保存为新预设（当前会话有效，刷新后丢失）'
      showToast(msg, 'success')
    } catch (err: any) {
      showToast(`保存失败：${err.message || '未知错误'}`, 'warning')
    }
  }

  const handleOverwritePreset = () => {
    if (!selectedId) {
      showToast('请先选择一个预设', 'warning')
      return
    }
    const preset = presets.find((p) => p.id === selectedId)
    if (!preset) return
    if (window.confirm(`确定用当前配置覆盖预设「${preset.name}」吗？`)) {
      try {
        overwrite(selectedId)
        showToast('已覆盖所选预设', 'success')
      } catch (err: any) {
        showToast(`覆盖失败：${err.message || '未知错误'}`, 'warning')
      }
    }
  }

  const handleDeletePreset = () => {
    if (!selectedId) {
      showToast('请先选择一个预设', 'warning')
      return
    }
    const preset = presets.find((p) => p.id === selectedId)
    if (!preset) return
    if (window.confirm(`确定删除预设「${preset.name}」吗？`)) {
      try {
        remove(selectedId)
        showToast('已删除所选预设', 'success')
      } catch (err: any) {
        showToast(`删除失败：${err.message || '未知错误'}`, 'warning')
      }
    }
  }

  const handleExportPresets = () => {
    try {
      if (presets.length === 0) {
        showToast('当前没有可导出的预设', 'warning')
        return
      }
      const blob = new Blob([exportJson()], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `feishu-bitable-presets-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      showToast('预设已导出', 'success')
    } catch (err: any) {
      showToast(`导出失败：${err.message || '未知错误'}`, 'warning')
    }
  }

  const handleImportClick = () => {
    fileInputRef.current?.click()
  }

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const text = await file.text()
      const result = importFromJson(text)
      if (result.ok) {
        showToast(`成功导入 ${result.count} 个预设`, 'success')
      } else {
        showToast(result.error, 'warning')
      }
    } catch (err: any) {
      showToast(`导入失败：${err.message || '未知错误'}`, 'warning')
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const validate = (): string | null => {
    if (!form.tableId) return '请选择数据表'
    if (!form.viewId) return '请选择视图'
    if (form.attachmentFieldIds.length === 0 && !form.recordContent) {
      return '请至少选择附件字段或开启记录内容导出'
    }
    if (form.recordContent && form.exportFieldIds.length === 0) {
      return '开启记录内容后，请选择要导出的字段'
    }
    if (form.fileNameType === 'field' && form.fileNameFieldIds.length === 0) {
      return '请选择用于命名的字段'
    }
    if (form.folderClassification && form.folderLevels.length === 0) {
      return '开启文件夹分类后，请至少添加一个目录层级'
    }
    if (form.folderClassification && form.folderLevels.some((l) => !l.fieldId)) {
      return '请为每个目录层级选择字段'
    }
    if ((form.markAfterDownload || form.onlyUnmarked) && !form.markFieldId) {
      return '请为下载标记选择一个字段'
    }
    return null
  }

  /** 轮询本机客户端任务进度，映射到插件进度弹窗 */
  const pollDesktopTask = (cfg: DesktopConfig, taskId: string) => {
    if (desktopTimerRef.current) window.clearInterval(desktopTimerRef.current)
    let lastLog = ''
    let failCount = 0
    const tick = async () => {
      const res = await getDesktopTask(cfg, taskId)
      if (!res.ok || !res.task) {
        failCount += 1
        if (failCount === 1) setDownloadLog((l) => [...l, `查询任务失败：${res.error || '未知错误'}`])
        // 连续多次查不到（客户端已重启 / 任务已被清除）：停止轮询并解除按钮禁用；
        // 本地缓存保留，可在「我的 → 残留任务」里手动清除或继续。
        if (failCount >= 3) {
          if (desktopTimerRef.current) {
            window.clearInterval(desktopTimerRef.current)
            desktopTimerRef.current = null
          }
          setIsDownloading(false)
          setIsPackaging(false)
          setDownloadLog((l) => [...l, '任务已失效（客户端查不到该任务），已停止轮询；可在「我的 → 残留任务」中清除或继续'])
        }
        return
      }
      failCount = 0
      const t = res.task
      // 文件进度映射
      const items = new Map<number, any>()
      t.items.forEach((it) => {
        const size = it.size || 0
        const loaded = it.loaded || 0
        const status = (it.status === 'success'
          ? 'success'
          : it.status === 'failed'
            ? 'failed'
            : it.status === 'downloading'
              ? 'downloading'
              : it.status === 'cancelled'
                ? 'cancelled'
                : 'pending') as any
        items.set(it.index, {
          index: it.index,
          name: it.name,
          size,
          loaded,
          status,
          message: it.message || ''
        })
      })
      setFileItems(items)
      // 统计一律以客户端任务为准：客户端返回的是真正在下载的文件集合，
      // 与准备阶段的单元格总数不同，这里做权威覆盖。
      const clientBytes = t.bytesTotal || Array.from(items.values()).reduce((s, i) => s + (i.size || 0), 0)
      setTotalBytes(clientBytes)
      const failed = t.items.filter((i) => i.status === 'failed').length
      setTotalFiles(t.items.length || 0)

      if (t.message && t.message !== lastLog) {
        lastLog = t.message
        setDownloadLog((l) => [...l, t.message])
      }

      if (t.status === 'running' || t.status === 'pending' || t.status === 'paused') {
        setIsDownloading(true)
        if (t.status === 'paused' && lastLog !== 'paused') {
          lastLog = 'paused'
          setDownloadLog((l) => [...l, '⏸ 下载已暂停（在电脑端客户端点击「暂停/继续」可恢复）'])
        }
        return
      }
      // 结束
      if (desktopTimerRef.current) {
        window.clearInterval(desktopTimerRef.current)
        desktopTimerRef.current = null
      }
      setIsDownloading(false)
      setIsPackaging(false)
      desktopTaskIdRef.current = null
      try { localStorage.removeItem('feishu_desktop_active_task') } catch {}
      const statusText: Record<string, string> = {
        done: '全部下载完成（本机客户端）',
        partial: `下载完成，${failed} 个失败（本机客户端）`,
        failed: '下载失败（本机客户端）',
        cancelled: '已取消（本机客户端）'
      }
      setDownloadLog((l) => [...l, statusText[t.status] || `任务结束：${t.status}`])
      if (t.status === 'done') {
        await showToast('本机客户端已完成全部下载', 'success')
      }
      // 下载成功后按成功文件的序号写回标记
      if ((t.status === 'done' || t.status === 'partial') && form.markAfterDownload && form.markFieldId) {
        try {
          const successIds = t.items
            .filter((i) => i.status === 'success')
            .map((i) => desktopIndexToRecordRef.current.get(i.index))
            .filter((id): id is string => !!id)
          await downloaderRefForMark.current?.markRecordsByIds(successIds)
        } catch {
          // 标记失败不影响主流程提示
        }
      }
    }
    desktopTimerRef.current = window.setInterval(tick, 600)
    tick()
  }

  /** 残留任务（localStorage 缓存的客户端 taskId）查询结果 */
  const [orphanTask, setOrphanTask] = useState<{
    taskId: string
    exists: boolean
    status: string
    error?: string
  } | null>(null)
  const [orphanChecking, setOrphanChecking] = useState(false)

  /** 查询残留任务：读本地缓存，并向客户端确认该任务是否还存在 */
  const handleCheckOrphanTask = async () => {
    let tid: string | null = null
    try {
      tid = localStorage.getItem('feishu_desktop_active_task')
    } catch {}
    if (!tid) {
      setOrphanTask(null)
      await showToast('没有残留任务', 'info')
      return
    }
    setOrphanChecking(true)
    const res = await getDesktopTask(desktopCfg, tid)
    setOrphanChecking(false)
    if (res.ok && res.task) {
      setOrphanTask({ taskId: tid, exists: true, status: res.task.status || 'unknown' })
    } else {
      setOrphanTask({ taskId: tid, exists: false, status: '已失效', error: res.error })
    }
  }

  /** 清除残留任务：清本地缓存、停轮询、解除「下载中」禁用状态 */
  const handleClearOrphanTask = async () => {
    try {
      localStorage.removeItem('feishu_desktop_active_task')
    } catch {}
    desktopTaskIdRef.current = null
    if (desktopTimerRef.current) {
      window.clearInterval(desktopTimerRef.current)
      desktopTimerRef.current = null
    }
    setIsDownloading(false)
    setIsPackaging(false)
    setOrphanTask(null)
    await showToast('已清除残留任务', 'success')
  }

  /** 继续残留任务：恢复轮询并打开进度弹窗 */
  const handleResumeOrphanTask = async () => {
    const tid = orphanTask?.taskId || desktopTaskIdRef.current
    if (!tid) {
      await showToast('没有可继续的残留任务', 'warning')
      return
    }
    const ping = await pingDesktop(desktopCfg)
    if (!ping.ok) {
      await showToast(`无法连接本机客户端（${ping.error || '未知错误'}）`, 'warning')
      return
    }
    if (!desktopCfg.token && ping.token) updateForm('desktopToken', ping.token)
    const cfg = { ...desktopCfg, token: desktopCfg.token || ping.token || '' }
    desktopTaskIdRef.current = tid
    setIsDownloading(true)
    setProgressOpen(true)
    setProgressMode('download')
    setDesktopPhase('downloading')
    setDownloadLog((l) => [...l, `已续接残留任务（${tid}）`])
    pollDesktopTask(cfg, tid)
  }

  /** 客户端自主换链：把任务描述发到客户端，由客户端登录态换链并下载 */
  const handleClientSelfDownload = async (selectedOnly: boolean) => {
    await showToast('正在把任务发送到本机客户端...', 'info')
    const ping = await pingDesktop(desktopCfg)
    if (!ping.ok) {
      await showToast(
        `无法连接本机客户端（${ping.error || '未知错误'}）。请先启动「飞书附件下载器」。`,
        'warning'
      )
      return
    }
    if (!desktopCfg.token && ping.token) updateForm('desktopToken', ping.token)
    const cfg = { ...desktopCfg, token: desktopCfg.token || ping.token || '' }
    const baseId = (selection?.baseId || '').trim()
    const tableId = (form.tableId || selection?.tableId || '').trim()
    const viewId = (form.viewId || selection?.viewId || '').trim()
    if (!baseId || !tableId) {
      await showToast('未能识别当前多维表格，请在客户端里用链接方式下载', 'warning')
      return
    }

    let recordIds: string[] = []
    if (selectedOnly) {
      recordIds = (await getSelectedRecordIds(form.tableId, form.viewId)) || []
      if (recordIds.length === 0) {
        await showToast('当前没有选中的记录', 'warning')
        return
      }
    }

    const name =
      form.zipNaming === 'custom' && form.zipNameCustom.trim()
        ? sanitizeFileName(form.zipNameCustom.trim())
        : activeTable?.name || '附件下载'

    setIsDownloading(true)
    setDesktopPhase('preparing')
    setDownloadLog((l) => [...l, '任务已发送到客户端，客户端正在用已登录的飞书账号换取直链...'])
    const r = await submitClientSelfTask(cfg, {
      baseId,
      tableId,
      viewId,
      fieldIds: form.attachmentFieldIds || [],
      recordIds,
      name,
      mode: form.downloadMode,
      outputDir: cfg.outputDir,
      concurrency: form.concurrency
    })
    if (!r.ok || !r.taskId) {
      setIsDownloading(false)
      await showToast(`任务传导失败：${r.error || '未知错误'}`, 'warning')
      return
    }
    desktopTaskIdRef.current = r.taskId
    setDesktopPhase('downloading')
    setPrepareProgress({ done: 0, total: 0 })
    setDownloadLog((l) => [...l, `客户端已接管任务（${r.count} 个文件），开始下载`])
    pollDesktopTask(cfg, r.taskId)
  }

  /** 方案A 秒级下载：客户端已配 personal_base_token 时，只把表格链接发过去，
   *  由客户端直接调飞书开放平台 API 秒级批量换链并下载。飞书端零换链等待。 */
  const handleQuickDownload = async (selectedOnly: boolean, pingToken: string, autoToken: string) => {
    const cfg = { ...desktopCfg, token: desktopCfg.token || pingToken || '' }
    await showToast('正在把表格链接发送到本机客户端（秒级换链）...', 'info')
    const baseId = (selection?.baseId || '').trim()
    const tableId = (form.tableId || selection?.tableId || '').trim()
    const viewId = (form.viewId || selection?.viewId || '').trim()
    if (!baseId || !tableId) {
      await showToast('未能识别当前多维表格，请在客户端里用链接方式下载', 'warning')
      return
    }
    let recordIds: string[] = []
    if (selectedOnly) {
      recordIds = (await getSelectedRecordIds(form.tableId, form.viewId)) || []
      if (recordIds.length === 0) {
        await showToast('当前没有选中的记录', 'warning')
        return
      }
    }
    const name =
      form.zipNaming === 'custom' && form.zipNameCustom.trim()
        ? sanitizeFileName(form.zipNameCustom.trim())
        : activeTable?.name || '附件下载'

    setIsDownloading(true)
    setProgressOpen(true)
    setProgressMode('download')
    setDesktopPhase('preparing')
    setDownloadLog(['表格链接已发送到客户端，正在通过飞书开放平台秒级批量换取直链...'])
    const r = await quickDownload(cfg, {
      baseId,
      tableId,
      viewId,
      fieldIds: form.attachmentFieldIds || [],
      recordIds,
      name,
      mode: form.downloadMode,
      outputDir: cfg.outputDir,
      concurrency: form.concurrency,
      fileNameType: form.fileNameType,
      fileNameFieldIds: form.fileNameFieldIds || [],
      fileNameOrderIds: form.fileNameOrderIds || [],
      nameDelimiter: form.nameDelimiter,
      folderClassification: form.folderClassification,
      folderLevels: form.folderLevels || [],
      personalBaseToken: autoToken || undefined
    })
    if (!r.ok || !r.taskId) {
      setIsDownloading(false)
      await showToast(`秒级任务传导失败：${r.error || '未知错误'}`, 'warning')
      return
    }
    desktopTaskIdRef.current = r.taskId
    setDesktopPhase('downloading')
    setDownloadLog((l) => [...l, `客户端已接管（开放平台模式），直链在后台换取，下载即将开始`])
    pollDesktopTask(cfg, r.taskId)
  }

  void handleClientSelfDownload // 保留备用入口，避免未使用告警

  /** 本机客户端下载流程：先探测 → 收集直链 → 下发任务 → 轮询进度 */
  const handleDesktopDownload = async (selectedOnly: boolean) => {
    // 探测客户端
    await showToast('正在连接本机客户端...', 'info')
    const ping = await pingDesktop(desktopCfg)
    if (!ping.ok) {
      await showToast(
        `无法连接本机客户端（${ping.error || '未知错误'}）。请先启动「飞书附件下载器」，并确认地址/端口/令牌一致。`,
        'warning'
      )
      return
    }
    if (!desktopCfg.token && ping.token) updateForm('desktopToken', ping.token)

    let selectedRecordIds: string[] | undefined
    if (selectedOnly) {
      selectedRecordIds = await getSelectedRecordIds(form.tableId, form.viewId)
      if (!selectedRecordIds || selectedRecordIds.length === 0) {
        await showToast('当前没有选中的记录', 'warning')
        return
      }
    }

    // 客户端是否支持分批追加（v1.5.0+）。旧客户端没有 append 接口，
    // 需退回「一次性收集全部直链再下发」，保证正在使用旧版本的用户不受影响。
    const clientVer = String(ping.version || '0')
    const verParts = clientVer.split('.').map((x) => parseInt(x, 10) || 0)
    const supportsAppend = verParts[0] > 1 || (verParts[0] === 1 && verParts[1] >= 5)
    if (!supportsAppend) {
      setDownloadLog((l) => [...l, `检测到客户端 v${clientVer} 不支持分批下载，将一次性准备全部直链（建议升级到 v1.5.0 可更快启动下载）`])
    }

    setFileItems(new Map())
    setTotalFiles(0)
    setTotalBytes(0)
    setStartTime(Date.now())
    setPackagingPercent(0)
    setIsPackaging(false)
    setDetailTab('all')
    setDownloadLog([])
    setIsDownloading(true)
    setProgressOpen(true)
    setProgressMode('download')
    setDesktopPhase('preparing')

    const cfgLocal: DownloadConfig = {
      tableId: form.tableId,
      viewId: form.viewId,
      attachmentFieldIds: form.attachmentFieldIds,
      fileNameType: form.fileNameType,
      fileNameFieldIds: form.fileNameFieldIds,
      fileNameOrderIds: form.fileNameOrderIds,
      nameDelimiter: form.nameDelimiter,
      downloadMode: form.downloadMode,
      folderClassification: form.folderClassification,
      folderLevels: form.folderLevels,
      recordContent: false,
      exportFormat: form.exportFormat,
      exportFieldIds: form.exportFieldIds,
      showFieldName: form.showFieldName,
      keepBlankLine: form.keepBlankLine,
      ignoreEmptyField: form.ignoreEmptyField,
      emptyFieldHandling: form.emptyFieldHandling,
      concurrency: form.concurrency,
      downloadExecution: 'desktop',
      ef2BasePath: '',
      formulaFieldId: form.formulaFieldId,
      markAfterDownload: false,
      onlyUnmarked: form.onlyUnmarked,
      markFieldId: form.markFieldId
    }
    const downloader = new AttachmentDownloader(
      cfgLocal,
      { fetchRecords, getCellString, getAttachmentUrl, getCellValue, setCellValue },
      form.zipNaming === 'custom' && form.zipNameCustom.trim()
        ? sanitizeFileName(form.zipNameCustom.trim())
        : activeTable?.name || '附件下载',
      fieldMap
    )
    downloaderRefForMark.current = downloader
    downloader.on((event) => {
      // 本机客户端模式下，准备阶段的事件只用于写日志。
      // 原因：pending 的 total 是「单元格里的附件总数」（含没换到直链的），
      // 与客户端实际收到的文件数不一致；若写进统计，会出现
      // 「文件总数 7 / 详情只有 3 个 / 进度按 20.11MB 分母却只累加 3 个文件字节」
      // 的错乱，表现为进度卡在个位数、看起来像插件自己在下载。
      // 因此桌面模式的统计一律以客户端返回的任务数据为准。
      const isDesktop = form.downloadExecution === 'desktop'
      if (event.type === 'pending') {
        if (isDesktop) {
          setPrepareProgress({ done: 0, total: event.total })
          setDownloadLog((l) => [...l, `准备阶段：共 ${event.total} 个附件，正在换取飞书直链...`])
        } else {
          setTotalFiles(event.total)
          setTotalBytes(event.totalBytes)
        }
      } else if (event.type === 'info') {
        setDownloadLog((l) => [...l, event.message])
      } else if (event.type === 'warn') {
        setDownloadLog((l) => [...l, `警告：${event.message}`])
      } else if (event.type === 'error') {
        setDownloadLog((l) => [...l, `失败 #${event.index}：${event.message}`])
      } else if (event.type === 'fileProgress') {
        if (isDesktop) {
          // 「直链已获取」不是下载进度，写进详情会显示成一堆 0% 的「下载中」。
          // 但要用它统计准备阶段的进度（文件多时换直链要很久，需要可见反馈）。
          setPrepareProgress((prev) => ({ ...prev, done: prev.done + 1 }))
          return
        }
        setFileItems((prev) => {
          const next = new Map(prev)
          next.set(event.item.index, event.item)
          return next
        })
      }
    })

    try {
      const zipName =
        form.zipNaming === 'custom' && form.zipNameCustom.trim()
          ? sanitizeFileName(form.zipNameCustom.trim())
          : activeTable?.name || '附件下载'

      // ===== 旧客户端降级：一次性收集全部直链再下发 =====
      if (!supportsAppend) {
        const items = await downloader.collectDesktopItems(selectedRecordIds)
        const okItems = items.filter((i) => i.url)
        if (okItems.length === 0) {
          setIsDownloading(false)
          await showToast('没有可下载的附件直链', 'warning')
          return
        }
        desktopIndexToRecordRef.current = new Map(items.map((i) => [i.index, i.recordId]))
        const submit = await submitDesktopTask(desktopCfg, {
          name: zipName,
          task_dir: zipName,
          mode: form.downloadMode,
          zip_name: form.downloadMode === 'zip' ? zipName : '',
          output_dir: desktopCfg.outputDir,
          concurrency: form.concurrency,
          items: okItems
        })
        if (!submit.ok || !submit.taskId) {
          setIsDownloading(false)
          await showToast(`下发任务失败：${submit.error || '未知错误'}`, 'warning')
          return
        }
        desktopTaskIdRef.current = submit.taskId
        try { localStorage.setItem('feishu_desktop_active_task', submit.taskId) } catch {}
        setDesktopPhase('downloading')
        pollDesktopTask(desktopCfg, submit.taskId)
        setDownloadLog((l) => [...l, `已获取 ${okItems.length} 条直链，正在下发到本机客户端...`])
        return
      }

      // ===== 分批流水线 =====
      // 每换好一批直链就立刻下发给客户端，客户端边下载边等下一批，
      // 不必等几千个直链全部就绪才开始下载。
      // 首批尽量小：让客户端在十几秒内就能开工下载，
      // 避免「等全部直链换完才开始」造成的长时间空等。
      const BATCH_SIZE = 40
      let taskId: string | null = null
      let dispatched = 0
      let totalFiles = 0
      // 客户端按「下发先后」重新编号（追加时 base=已有数量），因此这里的映射
      // 必须用下发序号而非 cell.order，否则写回标记会错位。
      const indexToRecord = new Map<number, string>()

      await downloader.collectDesktopItemsInBatches(
        BATCH_SIZE,
        async (batch, _doneCount, total) => {
          totalFiles = total
          for (const b of batch) {
            dispatched += 1
            indexToRecord.set(dispatched, b.recordId)
          }
          if (!taskId) {
            const submit = await submitDesktopTask(desktopCfg, {
              name: zipName,
              task_dir: zipName,
              mode: form.downloadMode,
              zip_name: form.downloadMode === 'zip' ? zipName : '',
              output_dir: desktopCfg.outputDir,
              concurrency: form.concurrency,
              items: batch,
              final: false
            } as any)
            if (!submit.ok || !submit.taskId) {
              throw new Error(submit.error || '下发任务失败')
            }
            taskId = submit.taskId
            desktopTaskIdRef.current = taskId
            try { localStorage.setItem('feishu_desktop_active_task', taskId) } catch {}
            setDesktopPhase('downloading')
            pollDesktopTask(desktopCfg, taskId)
            setDownloadLog((l) => [...l, `已下发第 1 批 ${batch.length} 个文件到本机客户端，客户端开始下载...`])
          } else {
            const r = await appendDesktopTask(desktopCfg, taskId, batch, false)
            setDownloadLog((l) => [...l, `已追加至 ${dispatched}/${total} 个文件（${r.added} 个），客户端继续下载...`])
          }
        },
        selectedRecordIds
      )

      if (!taskId) {
        setIsDownloading(false)
        await showToast('没有可下载的附件直链', 'warning')
        return
      }
      // 标记所有批次已下发，客户端完成剩余文件后即结束任务
      await appendDesktopTask(desktopCfg, taskId, [], true)
      desktopIndexToRecordRef.current = indexToRecord
      setDownloadLog((l) => [...l, `全部 ${dispatched} 个文件已下发给本机客户端（共 ${totalFiles} 个附件）`])
    } catch (err: any) {
      setIsDownloading(false)
      setDownloadLog((l) => [...l, `准备任务失败：${err?.message || '未知错误'}`])
      await showToast(`准备任务失败：${err?.message || '未知错误'}`, 'warning')
    }
  }

  const handleDownload = async (selectedOnly: boolean) => {
    const err = validate()
    if (err) {
      await showToast(err, 'warning')
      return
    }

    // 在客户端下载：先探测客户端是否在线
    if (form.downloadExecution !== 'browser') {
      const ping = await pingDesktop(desktopCfg)
      if (!ping.ok) {
        await showToast(`无法连接本机客户端（${ping.error || '未知错误'}）。请先启动「飞书附件下载器」。`, 'warning')
        return
      }
      if (!desktopCfg.token && ping.token) updateForm('desktopToken', ping.token)
      // 换链方式由用户显式选择：legacy=插件逐条换链（兜底）；token=表格授权码秒级换链
      if (form.chainMode === 'legacy') {
        setDownloadLog((l) => [...l, '换链方式：逐条换链（插件 JSBridge，较慢）'])
        await handleDesktopDownload(selectedOnly)
        return
      }
      const autoToken = personalBaseToken || (await fetchPersonalBaseToken())
      if (ping.personalTokenConfigured || autoToken) {
        if (!autoToken) {
          setDownloadLog((l) => [...l, '使用客户端已保存的表格授权码（方案A）秒级换链'])
        }
        await handleQuickDownload(selectedOnly, ping.token || '', autoToken)
        return
      }
      // 选了授权码换链但当前拿不到授权码：提示并降级为逐条换链（较慢）
      const noTokenWhy = personalTokenErrRef.current || '未知原因'
      setDownloadLog((l) => [...l, `未拿到授权码（${noTokenWhy}）；客户端也未保存授权码 → 本次改用逐条换链（较慢）`])
      await showToast(`未拿到授权码（${noTokenWhy}）。请到电脑端客户端「设置 → 表格授权码」粘贴该表授权码并点「验证」（会自动保存），再点下载即可秒级换链；本次先用逐条换链（较慢）`, 'warning')
      await handleDesktopDownload(selectedOnly)
      return
    }

    const hasPermission = await checkDownloadPermission()
    if (!hasPermission) {
      await showToast('您没有下载权限，请联系管理员', 'warning')
      return
    }

    let selectedRecordIds: string[] | undefined
    if (selectedOnly) {
      selectedRecordIds = await getSelectedRecordIds(form.tableId, form.viewId)
      if (!selectedRecordIds || selectedRecordIds.length === 0) {
        await showToast('当前没有选中的记录', 'warning')
        return
      }
    }

    const config: DownloadConfig = {
      tableId: form.tableId,
      viewId: form.viewId,
      attachmentFieldIds: form.attachmentFieldIds,
      fileNameType: form.fileNameType,
      fileNameFieldIds: form.fileNameFieldIds,
      fileNameOrderIds: form.fileNameOrderIds,
      nameDelimiter: form.nameDelimiter,
      downloadMode: form.downloadMode,
      folderClassification: form.folderClassification,
      folderLevels: form.folderLevels,
      recordContent: form.recordContent,
      exportFormat: form.exportFormat,
      exportFieldIds: form.exportFieldIds,
      showFieldName: form.showFieldName,
      keepBlankLine: form.keepBlankLine,
      ignoreEmptyField: form.ignoreEmptyField,
      emptyFieldHandling: form.emptyFieldHandling,
      concurrency: form.concurrency,
      downloadExecution: form.downloadExecution,
      ef2BasePath: form.ef2BasePath,
      formulaFieldId: form.formulaFieldId,
      markAfterDownload: form.markAfterDownload,
      onlyUnmarked: form.onlyUnmarked,
      markFieldId: form.markFieldId,
      markValue: form.markFieldId
        ? (fields.find((f) => f.id === form.markFieldId)?.type === FieldType.Checkbox ? true : '已下载')
        : true
    }

    setFileItems(new Map())
    setTotalFiles(0)
    setTotalBytes(0)
    setStartTime(Date.now())
    setPackagingPercent(0)
    setIsPackaging(false)
    setDetailTab('all')
    setDownloadLog([])
    setIsDownloading(true)
    setProgressOpen(true)
    setProgressMode('download')
    setDesktopPhase(null)
    cancelledRef.current = false

    const downloader = new AttachmentDownloader(
      config,
      { fetchRecords, getCellString, getAttachmentUrl, getCellValue, setCellValue },
      form.zipNaming === 'custom' && form.zipNameCustom.trim()
        ? sanitizeFileName(form.zipNameCustom.trim())
        : activeTable?.name || '附件下载',
      fieldMap
    )
    activeDownloaderRef.current = downloader
    retryDownloaderRef.current = downloader

    downloader.on((event) => {
      switch (event.type) {
        case 'pending':
          setTotalFiles(event.total)
          setTotalBytes(event.totalBytes)
          break
        case 'fileProgress':
          setFileItems((prev) => {
            const next = new Map(prev)
            next.set(event.item.index, event.item)
            return next
          })
          break
        case 'packaging':
          setIsPackaging(true)
          setPackagingPercent(event.percentage)
          break
        case 'error':
          setDownloadLog((l) => [...l, `失败 #${event.index}：${event.message}`])
          break
        case 'warn':
          setDownloadLog((l) => [...l, `警告：${event.message}`])
          break
        case 'info':
          setDownloadLog((l) => [...l, event.message])
          break
        case 'cancelled':
          setDownloadLog((l) => [...l, event.partialSaved ? '已取消，已打包已下载内容' : '已取消'])
          break
        case 'finished':
          setIsDownloading(false)
          setIsPackaging(false)
          activeDownloaderRef.current = null
          break
      }
    })

    await downloader.start(selectedRecordIds)
  }

  const handleExportEf2 = async () => {
    if (!form.tableId) {
      await showToast('请选择数据表', 'warning')
      return
    }
    if (!form.viewId) {
      await showToast('请选择视图', 'warning')
      return
    }
    if (form.attachmentFieldIds.length === 0) {
      await showToast('请先选择附件字段', 'warning')
      return
    }
    if (form.folderClassification) {
      if (form.folderLevels.length === 0) {
        await showToast('开启文件夹分类后，请至少添加一个目录层级', 'warning')
        return
      }
      if (form.folderLevels.some((l) => !l.fieldId)) {
        await showToast('请为每个目录层级选择字段', 'warning')
        return
      }
      if (!form.ef2BasePath.trim()) {
        await showToast('开启文件夹分类后，请填写 ef2 本地保存路径', 'warning')
        return
      }
    }

    // 若视图中有勾选记录，则只导出所选；否则导出全部
    let selectedRecordIds: string[] | undefined
    const sel = await getSelectedRecordIds(form.tableId, form.viewId)
    if (sel && sel.length > 0) selectedRecordIds = sel

    const scopeText = selectedRecordIds ? `所选 ${selectedRecordIds.length} 条记录` : '全部记录'

    const config: DownloadConfig = {
      tableId: form.tableId,
      viewId: form.viewId,
      attachmentFieldIds: form.attachmentFieldIds,
      fileNameType: form.fileNameType,
      fileNameFieldIds: form.fileNameFieldIds,
      fileNameOrderIds: form.fileNameOrderIds,
      nameDelimiter: form.nameDelimiter,
      downloadMode: form.downloadMode,
      folderClassification: form.folderClassification,
      folderLevels: form.folderLevels,
      recordContent: false,
      exportFormat: form.exportFormat,
      exportFieldIds: [],
      showFieldName: false,
      keepBlankLine: false,
      ignoreEmptyField: false,
      emptyFieldHandling: 'ignore',
      concurrency: form.concurrency,
      downloadExecution: form.downloadExecution,
      ef2BasePath: form.ef2BasePath,
      formulaFieldId: form.formulaFieldId
    }

    const downloader = new AttachmentDownloader(
      config,
      { fetchRecords, getCellString, getAttachmentUrl },
      activeTable?.name || '附件下载',
      fieldMap
    )
    previewDownloaderRef.current = downloader
    previewCtxRef.current = { selectedRecordIds, scopeText }

    // 打开「确认导出」预览弹窗，并计算目录树结构（不取直链、不下载）
    setPreviewLoading(true)
    setPreviewData(null)
    setPreviewOpen(true)
    try {
      const data = await downloader.previewEf2Structure(selectedRecordIds)
      setPreviewData(data)
    } catch (err: any) {
      await showToast(`预览失败：${err?.message || '未知错误'}`, 'warning')
      setPreviewOpen(false)
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleConfirmEf2Export = () => {
    const downloader = previewDownloaderRef.current
    const { selectedRecordIds, scopeText } = previewCtxRef.current
    setPreviewOpen(false)
    if (!downloader) return
    runEf2Export(downloader, selectedRecordIds, scopeText)
  }

  // 真正执行 ef2 导出（解析直链 + 生成 .ef2 文件），由「确认导出」按钮触发
  const runEf2Export = async (
    downloader: AttachmentDownloader,
    selectedRecordIds: string[] | undefined,
    scopeText: string
  ) => {
    setFileItems(new Map())
    setTotalFiles(0)
    setTotalBytes(0)
    setStartTime(Date.now())
    setPackagingPercent(0)
    setIsPackaging(false)
    setDetailTab('all')
    setDownloadLog([])
    setIsDownloading(true)
    setProgressOpen(true)
    setProgressMode('export')
    cancelledRef.current = false

    activeDownloaderRef.current = downloader

    downloader.on((event) => {
      switch (event.type) {
        case 'pending':
          setTotalFiles(event.total)
          setTotalBytes(event.totalBytes)
          break
        case 'fileProgress':
          setFileItems((prev) => {
            const next = new Map(prev)
            next.set(event.item.index, event.item)
            return next
          })
          break
        case 'error':
          setDownloadLog((l) => [...l, `失败 #${event.index}：${event.message}`])
          break
        case 'warn':
          setDownloadLog((l) => [...l, `警告：${event.message}`])
          break
        case 'info':
          setDownloadLog((l) => [...l, event.message])
          break
        case 'cancelled':
          setDownloadLog((l) => [...l, '已取消'])
          setIsDownloading(false)
          setIsPackaging(false)
          break
        case 'finished':
          setIsDownloading(false)
          setIsPackaging(false)
          activeDownloaderRef.current = null
          break
      }
    })

    try {
      const items = await downloader.collectEf2Items(selectedRecordIds)

      if (cancelledRef.current) {
        // 用户已取消，不导出文件
        return
      }

      if (items.length === 0) {
        await showToast('没有可导出的附件链接', 'warning')
        return
      }

      const stamp = new Date().toISOString().slice(0, 10)
      // 按「本地保存目录」分组去重文件名：同一目录下出现重名时，后续文件自动加 -1、-2（插入扩展名前）
      const usedNamesByFolder = new Map<string, Set<string>>()
      const ef2Lines = items.map((item) => {
        // ef2 文件格式约定：< 单独一行，URL 在下一行，字段行随后，> 单独一行
        // 参考 https://github.com/MotooriKashin/ef2
        const lines = ['<', item.url]
        if (item.folderPath) {
          // filepath 使用 Windows 单反斜杠路径，如 F:\Dir\Sub\
          lines.push(`filepath: ${item.folderPath}`)
        }
        let fileName = sanitizeFileName(item.displayName)
        if (!fileName) fileName = 'attachment'
        const folder = item.folderPath || ''
        const usedSet = usedNamesByFolder.get(folder) || new Set<string>()
        if (usedSet.has(fileName)) {
          const dot = fileName.lastIndexOf('.')
          const namePart = dot > 0 ? fileName.slice(0, dot) : fileName
          const extPart = dot > 0 ? fileName.slice(dot) : ''
          let idx = 1
          let candidate = `${namePart}-${idx}${extPart}`
          while (usedSet.has(candidate)) {
            idx += 1
            candidate = `${namePart}-${idx}${extPart}`
          }
          fileName = candidate
        }
        usedSet.add(fileName)
        usedNamesByFolder.set(folder, usedSet)
        lines.push(`filename: ${fileName}`)
        lines.push('>')
        return lines.join('\n')
      })
      const ef2Content = ef2Lines.join('\n')
      saveAs(new Blob([ef2Content], { type: 'text/plain;charset=utf-8' }), `IDM队列_${stamp}.ef2`)

      await showToast(
        `已导出 ${items.length} 个 IDM 队列条目（${scopeText}），同目录重名已自动加 -1/-2 序号；请双击 .ef2 文件用 IDM 下载，飞书直链有时效请尽快使用`,
        'success'
      )
    } catch (err: any) {
      await showToast(`导出失败：${err?.message || '未知错误'}`, 'warning')
    }
  }

  const handleCancel = () => {
    cancelledRef.current = true
    activeDownloaderRef.current?.cancel()
    // 本机客户端模式：通知客户端取消任务并停止轮询
    if (desktopTaskIdRef.current) {
      cancelDesktopTask(desktopCfg, desktopTaskIdRef.current)
      if (desktopTimerRef.current) {
        window.clearInterval(desktopTimerRef.current)
        desktopTimerRef.current = null
      }
      desktopTaskIdRef.current = null
      setIsDownloading(false)
      setDownloadLog((l) => [...l, '已向本机客户端发送取消指令'])
    }
    showToast('正在取消，请稍候...', 'info')
  }

  /** 单独重新下载指定序号的失败文件（复用上一次的下载器与已成功缓存） */
  const handleRetryFailed = async (indices: number[]) => {
    const downloader = retryDownloaderRef.current
    if (!downloader || indices.length === 0) return
    setIsDownloading(true)
    setDetailTab('failed')
    await downloader.retryFailed(indices)
  }

  const handleCopyMemberId = async () => {
    try {
      await navigator.clipboard.writeText(memberInfo.id)
      showToast('会员 ID 已复制', 'success')
    } catch {
      showToast('复制失败', 'warning')
    }
  }

  const formatDate = (d: Date) => {
    const yyyy = d.getFullYear()
    const mm = String(d.getMonth() + 1).padStart(2, '0')
    const dd = String(d.getDate()).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const mi = String(d.getMinutes()).padStart(2, '0')
    return `${yyyy}/${mm}/${dd} ${hh}:${mi}`
  }

  if (loading) {
    return (
      <div className="plugin-container center">
        <div className="spinner" />
        <p>正在加载多维表格信息...</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="plugin-container center error">
        <p>加载失败：{error}</p>
        <p>请确认已打开一个多维表格，并拥有查看权限。</p>
      </div>
    )
  }

  return (
    <div className="plugin-container">
      {/* Header */}
      <div className="plugin-header">
        <h1 className="plugin-title">附件批量下载</h1>
        <div className="header-actions">
          <button type="button" data-tip="帮助" onClick={() => showToast('请联系管理员获取帮助', 'info')}>
            {Icons.help}
          </button>
          <button type="button" data-tip="刷新" onClick={() => window.location.reload()}>
            {Icons.refresh}
          </button>
        </div>
      </div>

      <div className="tabs">
        <button
          className={activeTab === 'download' ? 'active' : ''}
          onClick={() => setActiveTab('download')}
        >
          <span className="tab-icon">{Icons.cloudDownload}</span>
          下载
        </button>
        <button className={activeTab === 'my' ? 'active' : ''} onClick={() => { setActiveTab('my'); loadDownloadRecords() }}>
          <span className="tab-icon">{Icons.person}</span>
          我的
        </button>
      </div>

      {activeTab === 'download' && (
        <div className="panel">
          {/* 配置预设 */}
          <div className="card preset-card">
            <div className="preset-header">
              <span className="preset-title">
                <span className="preset-flag">{Icons.flag}</span>
                配置预设
              </span>
              <select
                className="preset-select"
                value={selectedId}
                onChange={(e) => handlePresetSelect(e.target.value)}
              >
                <option value="">选择配置预设</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <div className="preset-actions">
                <button
                  type="button"
                  className="action-blue"
                  data-tip="保存当前配置为新预设"
                  onClick={handleSaveNewPreset}
                >
                  {Icons.save}
                </button>
                <button
                  type="button"
                  className="action-blue"
                  data-tip="用当前配置覆盖所选预设"
                  onClick={handleOverwritePreset}
                  disabled={!selectedId}
                >
                  {Icons.edit}
                </button>
                <button
                  type="button"
                  data-tip="导出预设"
                  onClick={handleExportPresets}
                  disabled={presets.length === 0}
                >
                  {Icons.download2}
                </button>
                <button type="button" data-tip="从 JSON 文件导入预设" onClick={handleImportClick}>
                  {Icons.upload}
                </button>
                <button
                  type="button"
                  className="action-red"
                  data-tip="删除所选预设"
                  onClick={handleDeletePreset}
                  disabled={!selectedId}
                >
                  {Icons.delete}
                </button>
              </div>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />
          </div>

          {/* 数据范围 */}
          <div className="card">
            <div className="card-title">数据范围</div>

            <div className="form-row">
              <label className="form-label">数据表</label>
              <div className="form-control">
                <select value={form.tableId} onChange={(e) => updateForm('tableId', e.target.value)}>
                  <option value="">请选择数据表</option>
                  {tableInfoList.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row">
              <label className="form-label">
                视图
                <Info tip="只会下载当前视图中可见的记录" />
              </label>
              <div className="form-control">
                <select value={form.viewId} onChange={(e) => updateForm('viewId', e.target.value)}>
                  <option value="">请选择视图</option>
                  {views.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* 下载来源 */}
          <div className="card">
            <div className="card-title">下载来源</div>

            <div className="form-row">
              <label className="form-label">
                附件字段
                <Info tip="选择包含附件的字段，可多选" />
              </label>
              <div className="form-control">
                <TagSelector
                  options={attachmentFields}
                  selected={form.attachmentFieldIds}
                  onChange={handleAttachmentChange}
                  placeholder="请选择附件字段"
                  emptyText="无更多附件字段"
                />
              </div>
            </div>

            <div className="form-row">
              <label className="form-label">
                公式字段
                <Info tip="若公式字段返回附件，可同时作为下载来源；默认不选" />
              </label>
              <div className="form-control">
                <select
                  value={form.formulaFieldId}
                  onChange={(e) => updateForm('formulaFieldId', e.target.value)}
                >
                  <option value="">请选择返回附件的公式（默认不选）</option>
                  {formulaFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-row">
              <label className="form-label">
                下载链接字段
                <Info tip="存放下载链接的字段（预留，当前默认从附件直链下载）" />
              </label>
              <div className="form-control">
                <select value={form.urlFieldId} onChange={(e) => updateForm('urlFieldId', e.target.value)}>
                  <option value="">请选择存放下载链接的字段</option>
                  {urlFields.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button className="advanced-toggle" onClick={() => setAdvancedOpen((v) => !v)}>
              高级设置
              <span className={`advanced-chevron ${advancedOpen ? 'open' : ''}`}>▼</span>
            </button>

            {advancedOpen && (
              <div className="advanced-body">
                <div className="form-row">
                  <label className="form-label">并发数</label>
                  <div className="form-control">
                    <input
                      type="number"
                      min={1}
                      max={20}
                      value={form.concurrency}
                      onChange={(e) =>
                        updateForm(
                          'concurrency',
                          Math.max(1, Math.min(20, Number(e.target.value) || 1))
                        )
                      }
                    />
                    <div className="hint">同时下载的文件数，建议 4-8；过大会触发飞书限流</div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 记录内容 */}
          <div className="card toggle-card">
            <div className="toggle-row">
              <span className="toggle-label">记录内容</span>
              <Switch checked={form.recordContent} onChange={(v) => updateForm('recordContent', v)} />
            </div>
          </div>

          {/* 导出格式 */}
          {form.recordContent && (
            <div className="card">
              <div className="form-row">
                <label className="form-label">导出格式</label>
                <div className="form-control">
                  <select
                    value={form.exportFormat}
                    onChange={(e) => updateForm('exportFormat', e.target.value as any)}
                  >
                    <option value="txt">TXT</option>
                    <option value="md">Markdown</option>
                    <option value="json">JSON</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* 命名与目录 */}
          <div className="card">
            <div className="card-title">命名与目录</div>
            <div className="form-row">
              <label className="form-label">文件命名方式</label>
              <div className="form-control">
                <select
                  value={form.fileNameType}
                  onChange={(e) => updateForm('fileNameType', e.target.value as 'original' | 'field')}
                >
                  <option value="original">原文件名称</option>
                  <option value="field">从表字段选择</option>
                </select>
              </div>
            </div>

            {form.fileNameType === 'field' && (
              <div className="form-row">
                <label className="form-label">文件名字段</label>
                <div className="form-control">
                  <TagSelector
                    options={textFields}
                    selected={form.fileNameFieldIds}
                    onChange={handleNameFieldChange}
                    placeholder="可选，用于生成文件名，不会自动写入文件内容"
                    emptyText="无更多字段"
                  />
                </div>
              </div>
            )}

            {form.recordContent && (
              <>
                <div className="form-row">
                  <label className="form-label">要导出的字段</label>
                  <div className="form-control">
                    <TagSelector
                      options={allExportableFields}
                      selected={form.exportFieldIds}
                      onChange={handleExportFieldChange}
                      placeholder="选择要导出的字段"
                      emptyText="无更多字段"
                    />
                  </div>
                </div>

                <div className="card toggle-card inner">
                  <div className="toggle-row">
                    <span className="toggle-label">显示字段名</span>
                    <Switch
                      checked={form.showFieldName}
                      onChange={(v) => updateForm('showFieldName', v)}
                    />
                  </div>
                </div>

                <div className="card toggle-card inner">
                  <div className="toggle-row">
                    <span className="toggle-label">字段之间保留空行</span>
                    <Switch
                      checked={form.keepBlankLine}
                      onChange={(v) => updateForm('keepBlankLine', v)}
                    />
                  </div>
                </div>

                <div className="form-row checkbox-row-wrap">
                  <Checkbox
                    checked={form.ignoreEmptyField}
                    onChange={(v) => updateForm('ignoreEmptyField', v)}
                  >
                    忽略空字段
                  </Checkbox>
                </div>

                <div className="form-row">
                  <label className="form-label">空字段处理</label>
                  <div className="form-control">
                    <select
                      value={form.emptyFieldHandling}
                      onChange={(e) => updateForm('emptyFieldHandling', e.target.value as any)}
                    >
                      <option value="ignore">忽略空字段</option>
                      <option value="keep">保留空字段</option>
                    </select>
                  </div>
                </div>
              </>
            )}
          </div>

          {/* 文件夹分类 */}
          <div className="card toggle-card">
            <div className="toggle-row">
              <span className="toggle-label">文件夹分类</span>
              <Switch
                checked={form.folderClassification}
                onChange={(v) => updateForm('folderClassification', v)}
              />
            </div>
          </div>

          {form.folderClassification && (
            <div className="card">
              <div className="card-title">
                目录层级
                <Info tip="按字段值创建多级文件夹，ZIP 打包与导出 ef2 队列文件时均生效" />
              </div>
              <div className="form-row">
                <label className="form-label">
                  本地保存路径
                  <Info tip="IDM 下载时，附件将保存到该 Windows 目录下。例如：F:\\Downloads\\飞书附件" />
                </label>
                <div className="form-control">
                  <input
                    type="text"
                    placeholder="F:\\Downloads\\飞书附件"
                    value={form.ef2BasePath}
                    onChange={(e) => updateForm('ef2BasePath', e.target.value)}
                  />
                  <div className="hint">仅在导出 .ef2 队列文件时使用；留空则按 IDM 默认下载目录</div>
                </div>
              </div>
              {form.folderLevels.map((level, index) => (
                <div className="folder-level-row" key={level.id || `${level.fieldId}-${index}`}>
                  <span className="folder-level-index">{index + 1}</span>
                  <select
                    value={level.fieldId}
                    onChange={(e) => handleFolderLevelChange(index, e.target.value)}
                  >
                    <option value="">请选择目录字段</option>
                    {textFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  <div className="folder-level-actions">
                    <button
                      type="button"
                      data-tip="上移一层"
                      title="上移一层"
                      disabled={index === 0 || form.folderLevels.length < 2}
                      onClick={() => handleMoveFolderLevel(index, -1)}
                    >
                      {Icons.arrowUp}
                    </button>
                    <button
                      type="button"
                      data-tip="下移一层"
                      title="下移一层"
                      disabled={index === form.folderLevels.length - 1 || form.folderLevels.length < 2}
                      onClick={() => handleMoveFolderLevel(index, 1)}
                    >
                      {Icons.arrowDown}
                    </button>
                    <button type="button" className="action-red" onClick={() => handleRemoveFolderLevel(index)}>
                      {Icons.delete}
                    </button>
                  </div>
                </div>
              ))}
              <button type="button" className="add-level-btn" onClick={handleAddFolderLevel}>
                <span className="btn-icon">{Icons.plus}</span>
                添加目录层级
              </button>
            </div>
          )}

          {/* 下载配置 */}
          <div className="card">
            <div className="card-title">下载配置</div>
            <div className="form-row">
              <label className="form-label">
                下载工具
                <button
                  type="button"
                  className="help-dot"
                  title="下载工具对比"
                  onClick={() => setToolHelpOpen((v) => !v)}
                >
                  ?
                </button>
              </label>
              <div className="form-control">
                <div className="exec-choice-group">
                  <label
                    className={`exec-choice${form.downloadExecution === 'browser' ? ' active' : ''}`}
                    onClick={() => updateForm('downloadExecution', 'browser')}
                  >
                    <input
                      type="radio"
                      name="downloadExecution"
                      checked={form.downloadExecution === 'browser'}
                      onChange={() => updateForm('downloadExecution', 'browser')}
                    />
                    <span>
                      <span className="exec-choice-title">在飞书端下载</span>
                    </span>
                  </label>
                  <label
                    className={`exec-choice${form.downloadExecution !== 'browser' ? ' active' : ''}`}
                    onClick={() => updateForm('downloadExecution', 'desktop')}
                  >
                    <input
                      type="radio"
                      name="downloadExecution"
                      checked={form.downloadExecution !== 'browser'}
                      onChange={() => updateForm('downloadExecution', 'desktop')}
                    />
                    <span>
                      <span className="exec-choice-title">
                        在客户端下载
                        <span className="exec-badge">推荐</span>
                      </span>
                    </span>
                  </label>
                </div>

                {form.downloadExecution !== 'browser' && (
                  <div className="chain-mode">
                    <div className="chain-mode-label">换链方式</div>
                    <div className="chain-mode-group">
                      <button
                        type="button"
                        className={`chain-pill${form.chainMode !== 'legacy' ? ' active' : ''}`}
                        onClick={() => updateForm('chainMode', 'token')}
                      >
                        授权码换链（秒级）
                      </button>
                      <button
                        type="button"
                        className={`chain-pill${form.chainMode === 'legacy' ? ' active' : ''}`}
                        onClick={() => updateForm('chainMode', 'legacy')}
                      >
                        逐条换链（较慢）
                      </button>
                    </div>
                  </div>
                )}

                {toolHelpOpen && (
                  <div className="tool-help">
                    <div className="tool-help-title">下载工具对比</div>
                    <table className="tool-help-table">
                      <thead>
                        <tr>
                          <th>方式</th>
                          <th>速度</th>
                          <th>说明</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>在飞书端下载</td>
                          <td>中</td>
                          <td>浏览器直接下载，无需安装；文件多时受浏览器内存限制。</td>
                        </tr>
                        <tr>
                          <td>在客户端下载 · 授权码换链</td>
                          <td>秒级</td>
                          <td>用当前表格授权码批量换链后交给电脑端下载，需表格所有者或可管理权限。</td>
                        </tr>
                        <tr>
                          <td>在客户端下载 · 逐条换链</td>
                          <td>较慢</td>
                          <td>插件逐条换链，无需授权码，文件多时较慢。</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            {form.downloadExecution !== 'browser' && (
              <div className="desktop-panel">
                <div className="desktop-panel-title">
                  <span>本机客户端连接</span>
                  <span className={`conn-state ${desktopConnState}`}>
                    <span className="conn-state-dot" />
                    {desktopConnState === 'testing'
                      ? '连接中…'
                      : desktopConnState === 'ok'
                        ? desktopConnMsg || '已连接'
                        : desktopConnState === 'fail'
                          ? '连接失败'
                          : '未测试'}
                  </span>
                </div>
                <div className="dp-field">
                  <div className="dp-label">地址与端口</div>
                  <div className="desktop-conn-row">
                    <input
                      type="text"
                      placeholder="127.0.0.1"
                      value={form.desktopHost}
                      onChange={(e) => updateForm('desktopHost', e.target.value)}
                      style={{ flex: '1 1 auto' }}
                    />
                    <input
                      type="number"
                      placeholder="11549"
                      value={form.desktopPort}
                      onChange={(e) => updateForm('desktopPort', Number(e.target.value))}
                      style={{ flex: '0 0 96px' }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={async () => {
                        setDesktopConnState('testing')
                        setDesktopConnMsg('')
                        const res = await pingDesktop(desktopCfg)
                        if (res.ok) {
                          setDesktopConnState('ok')
                          setDesktopConnMsg(`已连接 v${res.version || '?'}`)
                          if (res.token) updateForm('desktopToken', res.token)
                          await showToast(`已连接本机客户端 v${res.version || '?'}`, 'success')
                        } else {
                          setDesktopConnState('fail')
                          setDesktopConnMsg('')
                          await showToast(
                            `连接失败：${res.error || '请确认客户端已启动'}`,
                            'warning'
                          )
                        }
                      }}
                    >
                      测试连接
                    </button>
                  </div>
                  <div className="dp-hint">端口需与客户端「设置 → 服务」一致（默认 11549）</div>
                </div>
                <div className="dp-field">
                  <div className="dp-label">客户端令牌</div>
                  <input
                    type="text"
                    placeholder="在客户端「设置 → 凭证」复制"
                    value={form.desktopToken}
                    onChange={(e) => updateForm('desktopToken', e.target.value)}
                  />
                  <div className="dp-hint">
                    打开客户端窗口 → 顶部「设置」→ 访问令牌 → 点「复制令牌」粘贴到这里。
                  </div>
                </div>
                <div className="dp-field">
                  <div className="dp-label">保存目录（可选）</div>
                  <input
                    type="text"
                    placeholder="留空则用客户端默认目录"
                    value={form.desktopOutputDir}
                    onChange={(e) => updateForm('desktopOutputDir', e.target.value)}
                  />
                  <div className="dp-hint">
                    Windows 路径，如 C:\Users\你的用户名\Downloads\附件。留空使用客户端配置的输出目录。
                  </div>
                </div>
                <div className="dp-install">
                  <div className="dp-install-text">
                    <b>还没有装客户端？</b>
                    <span>下载后双击运行即可，无需安装、无需配置环境。</span>
                  </div>
                  <div className="dp-install-actions">
                    <a
                      className="dp-install-btn"
                      href={DESKTOP_CLIENT_DOWNLOAD_URL}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(e) => {
                        // 飞书侧边栏无法直接下载 exe，改为复制下载页链接并新开
                        e.preventDefault()
                        try {
                          navigator.clipboard?.writeText(DESKTOP_CLIENT_DOWNLOAD_URL)
                        } catch {}
                        showToast(
                          '已复制下载页链接并打开新窗口，在新页面点「下载 Windows 客户端」即可。',
                          'info'
                        )
                        window.open(DESKTOP_CLIENT_DOWNLOAD_URL, '_blank')
                      }}
                    >
                      ⬇ 下载客户端
                    </a>
                    <a
                      className="dp-install-alt"
                      href={DESKTOP_CLIENT_DOWNLOAD_ALT}
                      target="_blank"
                      rel="noreferrer"
                      title="直接下载 exe（备用）"
                    >
                      直链下载
                    </a>
                  </div>
                </div>
              </div>
            )}

            <div className="form-row">
              <label className="form-label">输出方式</label>
              <div className="form-control">
                <select
                  value={form.downloadMode}
                  onChange={(e) => updateForm('downloadMode', e.target.value as 'zip' | 'individual')}
                >
                  <option value="zip">打包为 ZIP 下载</option>
                  <option value="individual">单独下载</option>
                </select>
              </div>
            </div>

            <div className="form-row">
              <label className="form-label">ZIP 命名方式</label>
              <div className="form-control">
                <select
                  value={form.zipNaming}
                  onChange={(e) => updateForm('zipNaming', e.target.value as 'table' | 'custom')}
                >
                  <option value="table">数据表名称（默认）</option>
                  <option value="custom">自定义名称</option>
                </select>
                {form.zipNaming === 'custom' && (
                  <input
                    type="text"
                    style={{ marginTop: 8 }}
                    placeholder="输入 ZIP 文件名（不含 .zip）"
                    value={form.zipNameCustom}
                    onChange={(e) => updateForm('zipNameCustom', e.target.value)}
                  />
                )}
              </div>
            </div>
          </div>

          {/* 下载标记 */}
          <div className="card toggle-card">
            <div className="toggle-row">
              <span className="toggle-label">
                下载后标记
                <Info tip="下载成功后，把对应记录标记为已下载（需选择标记字段）" />
              </span>
              <Switch checked={form.markAfterDownload} onChange={(v) => updateForm('markAfterDownload', v)} />
            </div>
          </div>

          <div className="card toggle-card">
            <div className="toggle-row">
              <span className="toggle-label">
                仅下载未标记记录
                <Info tip="跳过已标记的记录，只下载未标记的（需选择标记字段）" />
              </span>
              <Switch checked={form.onlyUnmarked} onChange={(v) => updateForm('onlyUnmarked', v)} />
            </div>
          </div>

          {(form.markAfterDownload || form.onlyUnmarked) && (
            <div className="card">
              <div className="form-row">
                <label className="form-label">
                  标记字段
                  <Info tip="勾选框字段写入「是」，文本字段写入「已下载」" />
                </label>
                <div className="form-control">
                  <select
                    value={form.markFieldId}
                    onChange={(e) => updateForm('markFieldId', e.target.value)}
                  >
                    <option value="">请选择标记字段</option>
                    {markFields.map((f) => (
                      <option key={f.id} value={f.id}>
                        {f.name}
                      </option>
                    ))}
                  </select>
                  {!form.markFieldId && (
                    <div className="hint">请选择一个勾选框或文本字段作为下载标记</div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="footer-actions">
            <button className="btn-secondary" onClick={() => handleDownload(true)} disabled={isDownloading}>
              下载所选记录
            </button>
            <button className="btn-primary" onClick={() => handleDownload(false)} disabled={isDownloading}>
              下载全部记录
              <span className="btn-icon">{Icons.cloudDownload}</span>
            </button>
          </div>
          <div className="footer-actions">
            <button
              className="btn-secondary full"
              onClick={handleExportEf2}
              disabled={isDownloading}
              title="导出 IDM ef2 队列文件，双击即可拉起 IDM 并按配置的目录层级下载"
            >
              导出 IDM 队列文件（.ef2）
            </button>
          </div>
        </div>
      )}

      {activeTab === 'my' && (
        <div className="panel my-panel">
          <div className="my-header">
            <h2>会员</h2>
            <button type="button" onClick={() => window.location.reload()}>
              {Icons.refresh}
            </button>
          </div>

          <div className="card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong>下载记录（本机客户端）</strong>
              <button type="button" className="btn-secondary" disabled={recordsLoading} onClick={loadDownloadRecords}>
                {recordsLoading ? '读取中…' : '刷新'}
              </button>
            </div>
            {downloadRecords.length === 0 ? (
              <div style={{ color: '#8a94a6', fontSize: 12 }}>点击「刷新」查看本机客户端的下载任务记录</div>
            ) : (
              <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                {downloadRecords.map((t) => {
                  const items = t.items || []
                  const fail = items.filter((i: any) => i.status === 'failed').length
                  const ok = items.filter((i: any) => i.status === 'success').length
                  const st = t.runtime?.status || t.status || '-'
                  return (
                    <div key={t.id} style={{ borderBottom: '1px solid #eef0f4', padding: '8px 0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{t.name || '未命名任务'}</span>
                        <span style={{ fontSize: 11, color: '#8a94a6' }}>{st}</span>
                      </div>
                      <div style={{ fontSize: 11, color: '#8a94a6', marginTop: 3 }}>
                        成功 {ok} / 失败 {fail} / 共 {items.length} · {new Date((t.created_at || 0) * 1000).toLocaleString()}
                      </div>
                      {fail > 0 && (
                        <button type="button" className="btn-secondary" style={{ marginTop: 6, fontSize: 11 }}
                          onClick={() => handleRetryTaskFailed(t.id)}>重试失败项（电脑端）</button>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          <div className="card" style={{ padding: 14, marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>残留任务（本机缓存）</strong>
              <button type="button" className="btn-secondary" disabled={orphanChecking} onClick={handleCheckOrphanTask}>
                {orphanChecking ? '查询中…' : '查询'}
              </button>
            </div>
            {orphanTask ? (
              <div style={{ marginTop: 8, fontSize: 12 }}>
                <div>
                  任务 ID：<span style={{ wordBreak: 'break-all' }}>{orphanTask.taskId}</span>
                </div>
                <div style={{ marginTop: 4, color: orphanTask.exists ? '#3370ff' : '#d83931' }}>
                  客户端状态：{orphanTask.exists ? orphanTask.status : '已失效（客户端中不存在）'}
                </div>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  <button type="button" className="btn-secondary" onClick={handleResumeOrphanTask}>
                    继续
                  </button>
                  <button type="button" className="btn-secondary" onClick={handleClearOrphanTask}>
                    清除
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ color: '#8a94a6', fontSize: 12, marginTop: 6 }}>
                点击「查询」查看本机缓存中残留的客户端任务，可清除或继续
              </div>
            )}
          </div>

          <div className="card member-card">
            <div className="member-row">
              <div className="member-label">会员 ID</div>
              <div className="member-id">{memberInfo.id}</div>
              <button type="button" className="copy-btn" onClick={handleCopyMemberId}>
                {Icons.copy}
                复制
              </button>
            </div>
          </div>

          <div className="card trial-card">
            <div className="trial-title">7天免费试用</div>
            <div className="trial-status">
              <span className="trial-date">有效期至 {formatDate(memberInfo.trialEnd)}</span>
              <span className="status-tag active">{memberInfo.status}</span>
            </div>
            <div className="trial-usage">
              <span>
                已使用 <strong>{memberInfo.used}</strong> / {memberInfo.total.toLocaleString()} 个文件
              </span>
              <span>
                剩余 <strong>{(memberInfo.total - memberInfo.used).toLocaleString()}</strong> 个文件
              </span>
            </div>
          </div>

          <div className="record-grid">
            <button type="button" className="record-item" onClick={() => showToast('暂无支付记录', 'info')}>
              <span className="record-icon">{Icons.card}</span>
              <span>支付记录</span>
            </button>
            <button type="button" className="record-item" onClick={() => showToast('暂无开通记录', 'info')}>
              <span className="record-icon">{Icons.qrcode}</span>
              <span>开通记录</span>
            </button>
            <button type="button" className="record-item" onClick={() => showToast('暂无消耗记录', 'info')}>
              <span className="record-icon">{Icons.minus}</span>
              <span>消耗记录</span>
            </button>
          </div>

          <div className="member-actions">
            <button type="button" className="btn-outline" onClick={() => showToast('功能开发中', 'info')}>
              兑换激活码
            </button>
            <button type="button" className="btn-primary" onClick={() => showToast('功能开发中', 'info')}>
              购买套餐
            </button>
          </div>

          <div className="version" onClick={handleVersionClick} title="" style={{ cursor: 'pointer' }}>
            当前版本 2.1.4
          </div>
        </div>
      )}

      {progressOpen && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!isDownloading) setProgressOpen(false)
          }}
        >
          <div className="modal download-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h4>{progressMode === 'export' ? '导出 IDM 队列文件（.ef2）' : '文件下载'}</h4>
              {!isDownloading && (
                <button className="close" onClick={() => setProgressOpen(false)}>
                  {Icons.close}
                </button>
              )}
            </div>
            <DownloadProgressBody
              progressMode={progressMode}
              isDownloading={isDownloading}
              isPackaging={isPackaging}
              fileItems={fileItems}
              totalFiles={totalFiles}
              totalBytes={totalBytes}
              startTime={startTime}
              packagingPercent={packagingPercent}
              desktopPhase={desktopPhase}
              prepareProgress={prepareProgress}
              detailTab={detailTab}
              setDetailTab={setDetailTab}
              downloadLog={downloadLog}
              onCancel={handleCancel}
              onRetryFailed={handleRetryFailed}
              onClose={() => setProgressOpen(false)}
            />
          </div>
        </div>
      )}

      {previewOpen && (
        <div className="modal-overlay" onClick={() => !previewLoading && setPreviewOpen(false)}>
          <div className="modal preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h4>确认导出 IDM 队列文件</h4>
              {!previewLoading && (
                <button className="close" onClick={() => setPreviewOpen(false)}>
                  {Icons.close}
                </button>
              )}
            </div>

            <div className="preview-body">
              {previewLoading ? (
                <div className="preview-loading">
                  <div className="spinner" />
                  <p>正在计算目录结构...</p>
                </div>
              ) : previewData ? (
                <>
                  <div className="preview-stats">
                    <div className="stat">
                      <div className="stat-num">{previewData.totalRecords}</div>
                      <div className="stat-label">记录数</div>
                    </div>
                    <div className="stat">
                      <div className="stat-num">{previewData.totalFiles}</div>
                      <div className="stat-label">预计文件数</div>
                    </div>
                    <div className="stat">
                      <div className={`stat-num ${previewData.duplicateWarnings > 0 ? 'warn' : ''}`}>
                        {previewData.duplicateWarnings}
                      </div>
                      <div className="stat-label">重名将自动加序号</div>
                    </div>
                  </div>

                  <div className="preview-tree-title">目录结构预览（前 {previewData.preview.length} 条记录）</div>
                  <div className="preview-tree">
                    {previewData.preview.map((p, i) => (
                      <div className="tree-folder" key={i}>
                        <div className="tree-folder-path">{p.folder}</div>
                        <ul className="tree-files">
                          {p.files.map((f, j) => (
                            <li key={j}>{f}</li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  <p className="preview-note">
                    飞书附件直链有时效（几十分钟~1 小时），导出 .ef2 后请尽快双击用 IDM 下载；落盘路径即上方预览中的目录。
                  </p>
                </>
              ) : (
                <p>暂无可预览的内容。</p>
              )}
            </div>

            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setPreviewOpen(false)} disabled={previewLoading}>
                取消
              </button>
              <button
                className="btn-primary"
                onClick={handleConfirmEf2Export}
                disabled={previewLoading || !previewData || previewData.totalFiles === 0}
              >
                确认导出
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 全局关闭锁定遮罩：被管理员关闭后所有实例显示，但仍可管理员登录恢复 */}
      {pluginDisabled && (
        <div className="modal-overlay">
          <div className="modal kill-lock">
            <h4>插件已停用</h4>
            <p>该插件已被管理员全局关闭，暂时无法使用。</p>
            <button type="button" className="btn-secondary" onClick={() => setAdminLoginOpen(true)}>
              管理员登录
            </button>
          </div>
        </div>
      )}

      {/* 管理员登录弹窗（隐蔽入口：连点版本号 5 次） */}
      {adminLoginOpen && (
        <div className="modal-overlay" onClick={() => setAdminLoginOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h4>管理员登录</h4>
              <button className="close" onClick={() => setAdminLoginOpen(false)}>
                ×
              </button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>账号</label>
                <input
                  value={adminAccount}
                  onChange={(e) => setAdminAccount(e.target.value)}
                  placeholder="请输入管理员账号"
                />
              </div>
              <div className="form-group">
                <label>密码</label>
                <input
                  type="password"
                  value={adminPassword}
                  onChange={(e) => setAdminPassword(e.target.value)}
                  placeholder="请输入密码"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleAdminLogin()
                  }}
                />
              </div>
              {adminError && <div className="form-error">{adminError}</div>}
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setAdminLoginOpen(false)}>
                取消
              </button>
              <button className="btn-primary" onClick={handleAdminLogin}>
                登录
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 管理面板：全局关闭 / 启用 */}
      {adminPanelOpen && (
        <div className="modal-overlay" onClick={() => setAdminPanelOpen(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h4>管理面板</h4>
              <button className="close" onClick={() => setAdminPanelOpen(false)}>
                ×
              </button>
            </div>
            <div className="modal-body">
              <p>
                当前状态：
                <strong className={pluginDisabled ? 'text-red' : 'text-green'}>
                  {pluginDisabled ? '已全局关闭' : '正常'}
                </strong>
              </p>
              <div className="form-group">
                <label>GitHub Token（用于写入 kill.json 实现全局开关，仅本地保存）</label>
                <input
                  type="password"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder={ghToken ? '已保存，留空则沿用' : '粘贴具有仓库写权限的 Token'}
                />
              </div>
              <p className="hint">全局关闭会更新线上 kill.json，所有加载该插件的实例将立即不可用；启用后恢复。</p>
            </div>
            <div className="modal-footer">
              <button className="btn-secondary" onClick={() => setAdminPanelOpen(false)}>
                关闭
              </button>
              {pluginDisabled ? (
                <button className="btn-primary" disabled={killBusy} onClick={() => updateKillFile(false)}>
                  启用插件
                </button>
              ) : (
                <button className="btn-danger" disabled={killBusy} onClick={() => updateKillFile(true)}>
                  {killBusy ? '处理中...' : '关闭插件'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

interface DownloadProgressBodyProps {
  progressMode: 'download' | 'export'
  isDownloading: boolean
  isPackaging: boolean
  fileItems: Map<number, FileItem>
  totalFiles: number
  totalBytes: number
  startTime: number | null
  packagingPercent: number
  desktopPhase: 'preparing' | 'downloading' | null
  prepareProgress: { done: number; total: number }
  detailTab: 'all' | 'running' | 'failed'
  setDetailTab: (tab: 'all' | 'running' | 'failed') => void
  downloadLog: string[]
  onCancel: () => void
  onRetryFailed: (indices: number[]) => void
  onClose: () => void
}

function DownloadProgressBody({
  progressMode,
  isDownloading,
  isPackaging,
  fileItems,
  totalFiles,
  totalBytes,
  startTime,
  packagingPercent,
  desktopPhase,
  prepareProgress,
  detailTab,
  setDetailTab,
  downloadLog,
  onCancel,
  onRetryFailed,
  onClose
}: DownloadProgressBodyProps) {
  const items = useMemo(() => Array.from(fileItems.values()).sort((a, b) => a.index - b.index), [fileItems])

  const { completedCount, failedCount, loadedBytes } = useMemo(() => {
    let completed = 0
    let failed = 0
    let loaded = 0
    for (const item of items) {
      if (item.status === 'success') completed++
      if (item.status === 'failed' || item.status === 'cancelled') failed++
      loaded += item.loaded
    }
    return { completedCount: completed, failedCount: failed, loadedBytes: loaded }
  }, [items])

  const overallPercent = useMemo(() => {
    if (progressMode === 'export') {
      // 导出 ef2 不下载字节，进度按「已解析直链条数 / 总数」估算
      if (totalFiles <= 0) return 0
      return Math.min(100, Math.round((completedCount / totalFiles) * 100))
    }
    if (totalBytes <= 0) return 0
    return Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
  }, [loadedBytes, totalBytes, completedCount, totalFiles, progressMode])

  const { speedText, etaText } = useMemo(() => {
    if (!startTime || loadedBytes <= 0) return { speedText: '--', etaText: '--' }
    const elapsed = (Date.now() - startTime) / 1000
    const speed = elapsed > 0 ? loadedBytes / elapsed : 0
    const remaining = totalBytes > loadedBytes ? totalBytes - loadedBytes : 0
    const eta = speed > 0 ? remaining / speed : 0
    return { speedText: formatSpeed(speed), etaText: formatSeconds(eta) }
  }, [startTime, loadedBytes, totalBytes])

  const isAllDone = !isDownloading && !isPackaging
  const headerStatus = useMemo(() => {
    if (isDownloading) {
      if (desktopPhase === 'preparing') return { text: '准备中：插件正在获取飞书直链...', color: 'blue' }
      if (desktopPhase === 'downloading') return { text: '下载中（本机客户端）...', color: 'blue' }
      return { text: progressMode === 'export' ? '生成 ef2 队列中...' : '下载中...', color: 'blue' }
    }
    if (failedCount > 0 && completedCount === 0) return { text: '失败', color: 'red' }
    if (failedCount > 0) return { text: '部分完成', color: 'orange' }
    return { text: progressMode === 'export' ? '导出成功' : '下载成功', color: 'green' }
  }, [isDownloading, completedCount, failedCount, progressMode, desktopPhase])

  const filteredItems = useMemo(() => {
    if (detailTab === 'running') return items.filter((i) => i.status === 'pending' || i.status === 'downloading')
    if (detailTab === 'failed') return items.filter((i) => i.status === 'failed' || i.status === 'cancelled')
    return items
  }, [items, detailTab])

  const runningCount = items.filter((i) => i.status === 'pending' || i.status === 'downloading').length

  return (
    <>
      <div className="modal-body download-modal-body">
        {/* 顶部状态卡片 */}
        <div className="download-status-card">
          <div className="download-status-left">
            <div className={`download-status-icon ${headerStatus.color}`}>{Icons.cloudDownload}</div>
            <div className="download-status-text">{headerStatus.text}</div>
          </div>
          <div className={`download-status-percent ${headerStatus.color}`}>{overallPercent}%</div>
        </div>
        <div className="download-progress-bar">
          <div
            className={`download-progress-fill ${headerStatus.color}`}
            style={{ width: `${overallPercent}%` }}
          />
        </div>

        {/* 统计网格 */}
        <div className="download-stats">
          <div className="download-stat">
            <div className="download-stat-label">文件总数</div>
            <div className="download-stat-value">{totalFiles}</div>
          </div>
          <div className="download-stat">
            <div className="download-stat-label">已完成</div>
            <div className="download-stat-value success">{completedCount}</div>
          </div>
          <div className="download-stat">
            <div className="download-stat-label">失败数量</div>
            <div className="download-stat-value fail">{failedCount}</div>
          </div>
          <div className="download-stat">
            <div className="download-stat-label">总大小</div>
            <div className="download-stat-value">{formatBytes(totalBytes)}</div>
          </div>
        </div>

        {/* 速度 / 剩余时间（准备阶段不显示，避免误以为在插件里下载） */}
        {desktopPhase === 'preparing' ? (
          <div className="prepare-hint">
            <div className="prepare-progress-row">
              <span>正在换取飞书签名直链（这一步不下载文件）</span>
              <span className="prepare-progress-num">
                {prepareProgress.total > 0
                  ? `${prepareProgress.done} / ${prepareProgress.total}（${Math.round((prepareProgress.done / prepareProgress.total) * 100)}%）`
                  : '--'}
              </span>
            </div>
            <div className="prepare-progress-bar">
              <div
                className="prepare-progress-fill"
                style={{
                  width: `${prepareProgress.total > 0
                    ? Math.min(100, (prepareProgress.done / prepareProgress.total) * 100)
                    : 0}%`
                }}
              />
            </div>
            <div className="prepare-tip">
              直链就绪后会自动交给本机客户端开始下载。文件较多时这一步需要一些时间，请勿关闭。
            </div>
          </div>
        ) : desktopPhase === 'downloading' ? (
          <>
            <div className="desktop-hint">
              <span className="desktop-hint-icon">💻</span>
              <span>
                文件正在下载到<b>你电脑上的「飞书附件下载器」</b>，本页面只显示进度。
                下载完成后可在客户端的「任务工作台」查看详情。
              </span>
            </div>
            <div className="download-metrics">
              <div className="download-metric">
                <span className="download-metric-icon">{Icons.download2}</span>
                <span className="download-metric-label">下载速度</span>
                <span className="download-metric-value">{speedText}</span>
              </div>
              <div className="download-metric">
                <span className="download-metric-icon">{Icons.info}</span>
                <span className="download-metric-label">剩余时间</span>
                <span className="download-metric-value">{etaText}</span>
              </div>
            </div>
          </>
        ) : (
          <div className="download-metrics">
            <div className="download-metric">
              <span className="download-metric-icon">{Icons.download2}</span>
              <span className="download-metric-label">下载速度</span>
              <span className="download-metric-value">{speedText}</span>
            </div>
            <div className="download-metric">
              <span className="download-metric-icon">{Icons.info}</span>
              <span className="download-metric-label">剩余时间</span>
              <span className="download-metric-value">{etaText}</span>
            </div>
          </div>
        )}

        {/* 打包进度（ZIP 模式或导出模式不显示） */}
        {progressMode === 'download' && (isPackaging || packagingPercent > 0) && (
          <div className="packaging-section">
            <div className="packaging-label">打包文件生成中：{packagingPercent.toFixed(2)}%已完成。</div>
            <div className="download-progress-bar small">
              <div
                className="download-progress-fill green"
                style={{ width: `${packagingPercent}%` }}
              />
            </div>
            <div className="packaging-percent">{Math.round(packagingPercent)}%</div>
          </div>
        )}

        {/* 下载详情 */}
        {items.length > 0 && (
          <div className="download-details">
            <div className="download-details-header">
              <div className="download-details-title">下载详情</div>
            </div>
            <div className="download-details-tabs">
              <button className={detailTab === 'all' ? 'active' : ''} onClick={() => setDetailTab('all')}>
                全部
              </button>
              <button className={detailTab === 'running' ? 'active' : ''} onClick={() => setDetailTab('running')}>
                进行中{runningCount > 0 ? ` (${runningCount})` : ''}
              </button>
              <button className={detailTab === 'failed' ? 'active' : ''} onClick={() => setDetailTab('failed')}>
                失败
              </button>
            </div>
            <div className="download-file-list">
              {filteredItems.map((item) => (
                <div key={item.index} className={`download-file-item ${item.status}`}>
                  <div className="download-file-main">
                    <div className="download-file-name" title={item.name}>
                      {item.name}
                    </div>
                    <div className="download-file-actions">
                      {(item.status === 'failed' || item.status === 'cancelled') && !isDownloading && (
                        <button
                          type="button"
                          className="retry-btn"
                          onClick={() => onRetryFailed([item.index])}
                          title="仅重新下载这个文件"
                        >
                          重新下载
                        </button>
                      )}
                      <StatusBadge status={item.status} />
                    </div>
                  </div>
                  <div className="download-file-progress-row">
                    <div className="download-progress-bar tiny">
                      <div
                        className={`download-progress-fill ${item.status}`}
                        style={{ width: `${item.size > 0 ? Math.min(100, Math.round((item.loaded / item.size) * 100)) : 0}%` }}
                      />
                    </div>
                    <div className="download-file-percent">
                      {item.size > 0 ? Math.min(100, Math.round((item.loaded / item.size) * 100)) : 0}% · {formatBytes(item.size)}
                    </div>
                  </div>
                  {item.message && <div className="download-file-message">{item.message}</div>}
                </div>
              ))}
              {filteredItems.length === 0 && (
                <div className="download-empty">
                  {detailTab === 'running' && isAllDone
                    ? '全部文件已完成'
                    : detailTab === 'failed' && isAllDone
                      ? '没有失败文件'
                      : '暂无记录'}
                </div>
              )}
            </div>
          </div>
        )}

        {/* 简洁日志（保留关键警告/错误） */}
        {downloadLog.length > 0 && (
          <div className="download-log">
            {downloadLog.slice(-5).map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
        )}
      </div>
      <div className="modal-footer download-modal-footer">
        {isDownloading && (
          <button className="btn-secondary" onClick={onCancel}>
            取消
          </button>
        )}
        {!isDownloading && failedCount > 0 && progressMode === 'download' && (
          <button
            className="btn-secondary"
            onClick={() => onRetryFailed(items.filter((i) => i.status === 'failed' || i.status === 'cancelled').map((i) => i.index))}
          >
            重试全部失败
          </button>
        )}
        {isAllDone && (
          <button className="btn-primary" onClick={onClose}>
            完成
          </button>
        )}
      </div>
    </>
  )
}

function StatusBadge({ status }: { status: FileItem['status'] }) {
  const map: Record<FileItem['status'], { text: string; cls: string }> = {
    pending: { text: '等待中', cls: 'pending' },
    downloading: { text: '下载中', cls: 'downloading' },
    success: { text: '下载成功', cls: 'success' },
    failed: { text: '下载失败', cls: 'failed' },
    cancelled: { text: '已取消', cls: 'cancelled' }
  }
  const { text, cls } = map[status]
  return <span className={`download-status-badge ${cls}`}>{text}</span>
}
