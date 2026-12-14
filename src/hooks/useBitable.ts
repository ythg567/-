import { useEffect, useState, useCallback } from 'react'
import { bitable, FieldType } from '@lark-base-open/js-sdk'

export { FieldType }

export interface IFieldMeta {
  id: string
  name: string
  type: number
  property?: any
}

export interface IViewMeta {
  id: string
  name: string
}

export interface ITableInfo {
  id: string
  name: string
  table: any
  fieldMetaList: IFieldMeta[]
  viewMetaList: IViewMeta[]
  /** 每个视图对应的「字段列显示顺序」（视图字段列表为有序），用于下拉框按表格列顺序展示 */
  viewFieldOrders: Record<string, string[]>
}

export interface IAttachmentFile {
  token: string
  name: string
  size: number
  type: string
  recordId: string
  fieldId: string
}

export interface IRecord {
  recordId: string
  fields: Record<string, any>
}

const SUPPORT_TEXT_FIELD_NAMES = [
  'Formula',
  'AutoNumber',
  'Barcode',
  'CreatedTime',
  'SingleSelect',
  'CreatedUser',
  'DateTime',
  'Location',
  'ModifiedTime',
  'ModifiedUser',
  'Number',
  'Phone',
  'Text',
  'Url',
  'User'
]

export const SUPPORT_TEXT_TYPES = SUPPORT_TEXT_FIELD_NAMES.map(
  (name) => (FieldType as any)[name]
).filter((v) => typeof v === 'number')

export function sortByOrder<T extends { id: string }>(target: T[], orderSource: { id: string }[]) {
  const orderMap = new Map(orderSource.map((item, index) => [item.id, index]))
  return [...target].sort((a, b) => {
    const ia = orderMap.has(a.id) ? orderMap.get(a.id)! : Infinity
    const ib = orderMap.has(b.id) ? orderMap.get(b.id)! : Infinity
    return ia - ib
  })
}

/** 给 Promise 加超时，避免某个飞书 SDK 调用挂起后永久阻塞 */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ])
}

export function useBitable() {
  const [loading, setLoading] = useState(true)
  const [tableInfoList, setTableInfoList] = useState<ITableInfo[]>([])
  const [selection, setSelection] = useState<{ tableId?: string; viewId?: string; baseId?: string; recordId?: string }>({})
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    // 保底：无论飞书 SDK 多慢/挂起，4 秒内一定放开界面，杜绝无限转圈
    const safety = setTimeout(() => {
      if (mounted) setLoading(false)
    }, 4000)

    async function init() {
      // 阶段 1：并行加载必要元数据，每个 SDK 调用短超时（3.5s），失败用空值兜底
      let infos: ITableInfo[] = []
      try {
        const [sel, metaResult] = await Promise.all([
          withTimeout(bitable.base.getSelection(), 3500).catch(() => null),
          withTimeout(bitable.base.getTableMetaList(), 3500).catch(() => [])
        ])
        const tableMetaList = ((metaResult as any[]) || []).filter((t: any) => t && t.name)

        infos = (await Promise.all(
          tableMetaList.map(async (meta: any) => {
            const table = await withTimeout(bitable.base.getTableById(meta.id), 3500).catch(() => null)
            if (!table) return null
            const [fieldMetaList, viewMetaList] = await Promise.all([
              withTimeout(table.getFieldMetaList(), 3500).catch(() => []),
              withTimeout(table.getViewMetaList(), 3500).catch(() => [])
            ])
            return {
              id: meta.id,
              name: meta.name,
              table,
              fieldMetaList: (fieldMetaList as IFieldMeta[]) || [],
              viewMetaList: (viewMetaList as IViewMeta[]) || [],
              viewFieldOrders: {} as Record<string, string[]>
            } as ITableInfo
          })
        )).filter((x): x is ITableInfo => !!x)

        if (!mounted) return
        setTableInfoList(infos)
        setSelection({
          tableId: (sel as any)?.tableId || infos[0]?.id || '',
          viewId: (sel as any)?.viewId || '',
          baseId: (sel as any)?.baseId || '',
          recordId: (sel as any)?.recordId || ''
        })
      } catch (err: any) {
        if (mounted) setError(err?.message || '初始化失败')
      } finally {
        clearTimeout(safety)
        if (mounted) setLoading(false)
      }

      // 阶段 2：后台并行拉取每个视图的字段列顺序（仅用于下拉排序），失败/超时不影响主界面
      if (!mounted || infos.length === 0) return
      for (const info of infos) {
        const pairs = (info.viewMetaList || []).map(async (v) => {
          try {
            const view: any = await withTimeout<any>(info.table.getViewById(v.id), 6000)
            const vFields: any[] = (await withTimeout<any[]>(view.getFieldMetaList(), 6000)) || []
            return [v.id, vFields.map((f: any) => String(f.id))] as [string, string[]]
          } catch {
            return [v.id, [] as string[]] as [string, string[]]
          }
        })
        const orders = await Promise.all(pairs)
        if (!mounted) return
        const orderMap: Record<string, string[]> = {}
        for (const [vid, ids] of orders) orderMap[vid] = ids
        setTableInfoList((prev) =>
          prev.map((t) => (t.id === info.id ? { ...t, viewFieldOrders: orderMap } : t))
        )
      }
    }
    init()
    return () => { mounted = false; clearTimeout(safety) }
  }, [])

  const getTableInfo = useCallback(
    (tableId: string) => tableInfoList.find((t) => t.id === tableId) || null,
    [tableInfoList]
  )

  const fetchRecords = useCallback(
    async (tableId: string, viewId: string, selectedRecordIds?: string[]): Promise<IRecord[]> => {
      const info = getTableInfo(tableId)
      if (!info) return []

      // 只下载勾选的多条记录
      if (selectedRecordIds && selectedRecordIds.length > 0) {
        const recs = await Promise.all(
          selectedRecordIds.map((id) => info.table.getRecordById(id))
        )
        return recs.map((rec, idx) => ({
          recordId: selectedRecordIds[idx],
          fields: rec?.fields || {}
        }))
      }

      const list: IRecord[] = []
      let pageToken: string | undefined
      do {
        const res = await info.table.getRecords({
          pageSize: 5000,
          viewId: viewId || undefined,
          pageToken
        })
        if (res?.records) {
          list.push(...res.records)
        }
        pageToken = res?.pageToken
        if (!res?.hasMore) break
      } while (pageToken)
      return list
    },
    [getTableInfo]
  )

  // 获取当前视图里被勾选（多选）的记录 ID 列表
  const getSelectedRecordIds = useCallback(
    async (tableId: string, viewId: string): Promise<string[]> => {
      const info = getTableInfo(tableId)
      if (!info || !viewId) return []
      try {
        const view = await info.table.getViewById(viewId)
        const ids = (await view.getSelectedRecordIdList()) || []
        return ids
      } catch {
        return []
      }
    },
    [getTableInfo]
  )

  const getCellString = useCallback(
    async (tableId: string, fieldId: string, recordId: string): Promise<string> => {
      const info = getTableInfo(tableId)
      if (!info || !fieldId || !recordId) return ''
      try {
        return (await info.table.getCellString(fieldId, recordId)) || ''
      } catch {
        return ''
      }
    },
    [getTableInfo]
  )

  const getAttachmentUrl = useCallback(
    async (tableId: string, token: string, fieldId: string, recordId: string): Promise<string> => {
      const info = getTableInfo(tableId)
      if (!info) return ''
      return info.table.getAttachmentUrl(token, fieldId, recordId)
    },
    [getTableInfo]
  )

  // 读取单元格原始值（用于「仅下载未标记记录」判断）
  const getCellValue = useCallback(
    async (tableId: string, fieldId: string, recordId: string): Promise<any> => {
      const info = getTableInfo(tableId)
      if (!info || !fieldId || !recordId) return null
      try {
        return await info.table.getCellValue(fieldId, recordId)
      } catch {
        return null
      }
    },
    [getTableInfo]
  )

  // 写入单元格（用于「下载后标记」）
  const setCellValue = useCallback(
    async (tableId: string, fieldId: string, recordId: string, value: any): Promise<boolean> => {
      const info = getTableInfo(tableId)
      if (!info || !fieldId || !recordId) return false
      try {
        return await info.table.setCellValue(fieldId, recordId, value)
      } catch {
        return false
      }
    },
    [getTableInfo]
  )

  const checkDownloadPermission = useCallback(async () => {
    try {
      const { base, PermissionEntity, OperationType } = await import('@lark-base-open/js-sdk')
      return await base.getPermission({
        entity: PermissionEntity.Base,
        type: OperationType.Printable
      })
    } catch {
      return true
    }
  }, [])

  const showToast = useCallback(async (message: string, toastType: 'info' | 'success' | 'warning' | 'error' = 'info') => {
    try {
      await bitable.ui.showToast({ toastType: toastType as any, message })
    } catch {
      // ignore
    }
  }, [])

  return {
    loading,
    error,
    tableInfoList,
    selection,
    setSelection,
    getTableInfo,
    fetchRecords,
    getSelectedRecordIds,
    getCellString,
    getAttachmentUrl,
    getCellValue,
    setCellValue,
    checkDownloadPermission,
    showToast
  }
}

export function isAttachmentField(field: IFieldMeta, allTables: ITableInfo[]) {
  if (field.type === FieldType.Attachment) return true
  if (field.type === FieldType.Lookup && field.property) {
    const { refFieldId, refTableId } = field.property
    const refTable = allTables.find((t) => t.id === refTableId)
    const refField = refTable?.fieldMetaList.find((f) => f.id === refFieldId)
    if (refField?.type === FieldType.Attachment) return true
  }
  return false
}
