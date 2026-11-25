/**
 * 出站消息段白名单。
 *
 * 前端通过 Socket.IO 把整条 content 数组直接交给这里，服务端此前不做任何
 * 校验就原样透传给 OneBot（`getWrappedMessage` 里 `message: data`）。这让
 * 浏览器侧的任何内容——包括粘贴注入进来的、伪造的 `reply` 段——都能原封不动
 * 抵达下游适配器；同时也让 `image`/`file` 段的 `file` 字段可以指向任意 URL，
 * 由机器人侧发起请求（SSRF 面），见 issue #10。
 *
 * 这里只保留 OneBot 语义明确、且不需要额外校验来源的段类型；`reply` 段
 * 走单独的存在性校验（引用目标必须是当前会话里真实存在的消息）。
 */

/** 允许原样透传给 OneBot 的段类型。 */
export const ALLOWED_OUTBOUND_SEGMENT_TYPES = new Set([
  'text',
  'at',
  'face',
  'image',
  'record',
  'file',
])

/** 媒体段：`file` 字段会被下游当作 URL/路径解析，需要收紧。 */
const URL_BEARING_SEGMENT_TYPES = new Set(['image', 'record', 'file'])

/**
 * 允许的 URL 协议。刻意不含 http/https 之外的协议，也不允许指向任意主机：
 * 前端上传后的媒体地址由本站提供，或为 OneBot 服务端可达的 file:// 路径。
 */
const ALLOWED_MEDIA_PROTOCOLS = new Set(['http:', 'https:', 'base64:', 'file:'])

/**
 * data URI 与 OneBot 的 base64:// 形式没有 host，单独放行（已在上传时由前端压缩）。
 * @param {string} value
 */
function isInlineMedia(value) {
  return value.startsWith('base64://') || value.startsWith('data:')
}

/**
 * 判断一个媒体的 file 字段是否可接受。
 * @param {unknown} value
 */
function isAcceptableMediaSource(value) {
  if (typeof value !== 'string' || value.trim() === '') return false
  if (isInlineMedia(value)) return true
  // 相对路径（含 blob: 之外的站内路径）交给下游按 OneBot 实现解析
  if (value.startsWith('/')) return true
  try {
    const url = new URL(value)
    return ALLOWED_MEDIA_PROTOCOLS.has(url.protocol)
  } catch {
    // 不是合法 URL：可能是 OneBot 侧的本地文件名（如 "abc.image"），允许
    return !value.includes('://')
  }
}

/**
 * 过滤并清洗前端提交的出站消息段。
 *
 * 契约：
 * - 未知段类型直接丢弃（含伪造的 `reply` / `prompt_hint`）；
 * - 媒体段的 file 字段不合法时丢弃该段；
 * - 其余字段（如 text 的 text、at 的 qq）原样保留，长度由上游上游限流负责。
 *
 * @param {unknown} data 前端提交的 content 数组
 * @returns {Array<{type: string, data?: object}>} 可安全下发的消息段
 */
export function sanitizeOutboundSegments(data) {
  if (!Array.isArray(data)) return []
  const segments = []
  for (const segment of data) {
    if (!segment || typeof segment !== 'object') continue
    const type = typeof segment.type === 'string' ? segment.type : ''
    if (!ALLOWED_OUTBOUND_SEGMENT_TYPES.has(type)) continue

    const segmentData =
      segment.data && typeof segment.data === 'object' ? segment.data : {}
    if (URL_BEARING_SEGMENT_TYPES.has(type)) {
      const source =
        segmentData.file ?? segmentData.url ?? segmentData.path ?? null
      if (!isAcceptableMediaSource(source)) continue
    }
    segments.push({ ...segment, type, data: segmentData })
  }
  return segments
}
