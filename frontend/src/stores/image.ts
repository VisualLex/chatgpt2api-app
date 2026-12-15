import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { DEFAULT_PROMPT, imageFailureText } from '@/lib/tasks'
import { submitTask } from '@/lib/taskClient'

export const MAX_FILE_SIZE = 12 * 1024 * 1024

export const GIF_MODELS = ['gpt-image-2.6', 'gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']

export interface ImageResult {
  loading: boolean
  taskId: string
  status: string
  url: string
  error: string
  format: string
}

export const image = reactive({
  prompt: DEFAULT_PROMPT,
  models: { items: [] as string[], loading: false, error: '' },
  prefs: { defaultModel: 'gpt-image-2', defaultImageTier: 'auto', loaded: false, saving: false, error: '', message: '' },
  model: 'gpt-image-2',
  tier: 'auto',
  animatedGif: false,
  gifFrameCount: 9,
  gifFrameDuration: 200,
  gifCapability: { enabled: false, loaded: false, supportedModels: [] as string[] },
  files: [] as File[],
  missingReferenceFiles: false,
  result: { loading: false, taskId: '', status: '', url: '', error: '', format: 'png' } as ImageResult,
  folder: { busy: false, note: '', dir: '', count: 0 },
  prefsInitialized: false,
  taskRestored: false,
})

export const imageModelOptions = (): string[] => {
  const set = new Set<string>()
  for (const item of [image.model, ...image.models.items, ...(image.animatedGif ? GIF_MODELS : [])]) if (item) set.add(item)
  return [...set]
}

export function setAnimatedGif(checked: boolean) {
  image.animatedGif = checked
  if (checked && !GIF_MODELS.includes(image.model)) image.model = GIF_MODELS[0]
}

export function setImageFiles(files: File[]) {
  image.files = files.slice(0, 5)
  image.missingReferenceFiles = false
}

export async function loadImageModels() {
  image.models.loading = true
  image.models.error = ''
  try {
    const r = await manage<{ models?: string[] }>('/local/models', { timeoutMs: 25_000 })
    const items = Array.isArray(r.models) ? r.models : []
    image.models.items = items
    image.models.loading = false
    image.models.error = items.length ? '' : '上游没有返回可用模型'
  } catch (error) {
    image.models.loading = false
    image.models.error = shortError(error)
  }
}

export async function loadImagePreferences() {
  try {
    const r = await manage<{ defaultModel?: string; defaultImageTier?: string }>('/local/image-preferences', { timeoutMs: 10_000 })
    image.prefs.defaultModel = String(r.defaultModel || 'gpt-image-2')
    image.prefs.defaultImageTier = String(r.defaultImageTier || 'auto')
    image.prefs.loaded = true
    image.prefs.error = ''
    // Only initialize the drafts from defaults once per page lifetime.
    if (!image.prefsInitialized) {
      image.model = image.prefs.defaultModel
      image.tier = image.prefs.defaultImageTier
      image.prefsInitialized = true
    }
  } catch (error) {
    image.prefs.error = '读取图片偏好失败：' + shortError(error)
  }
}

export async function saveImagePreferences() {
  image.prefs.saving = true
  image.prefs.error = ''
  image.prefs.message = ''
  try {
    const r = await manage<{ defaultModel?: string; defaultImageTier?: string }>('/local/image-preferences', { method: 'POST', body: { defaultModel: image.model, defaultImageTier: image.tier }, timeoutMs: 10_000 })
    image.prefs.defaultModel = r.defaultModel ?? image.model
    image.prefs.defaultImageTier = r.defaultImageTier ?? image.tier
    image.prefs.saving = false
    image.prefs.loaded = true
    image.prefs.message = '默认模型和分辨率已保存'
  } catch (error) {
    image.prefs.saving = false
    image.prefs.error = shortError(error)
  }
}

export async function loadGifCapability() {
  try {
    const result = await manage<{ enabled?: boolean; supportedModels?: string[] }>('/local/gif-capabilities', { timeoutMs: 10_000 })
    image.gifCapability = { enabled: result.enabled === true, loaded: true, supportedModels: result.supportedModels || [] }
  } catch {
    image.gifCapability = { enabled: false, loaded: true, supportedModels: [] }
  }
}

function readFileAsBase64(file: File): Promise<{ b64_json: string; mime_type: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.onload = () => {
      const result = String(reader.result || '')
      const raw = result.split(',')[1] || ''
      if (!raw) reject(new Error('图片为空'))
      else resolve({ b64_json: raw, mime_type: file.type || 'image/png' })
    }
    reader.readAsDataURL(file)
  })
}

export async function generate() {
  if (image.result.loading) return
  const pr = image.prompt.trim()
  if (!pr) {
    image.result = { loading: false, taskId: '', status: '', url: '', error: '请输入提示词', format: image.result.format }
    return
  }
  if (image.missingReferenceFiles) {
    image.result = { ...image.result, loading: false, url: '', error: '原任务的参考图片未完整保存，请重新选择参考图片后再生成。' }
    return
  }
  if (image.animatedGif && image.files.length) {
    image.result = { ...image.result, loading: false, url: '', error: '原生 GIF 暂仅支持文生图，请移除参考图片' }
    return
  }
  if (image.animatedGif && image.gifCapability.loaded && !image.gifCapability.enabled) {
    image.result = { ...image.result, loading: false, url: '', error: '当前号池 GIF 通道不可用，请重启程序及托管后端' }
    return
  }
  if (image.animatedGif && (!Number.isInteger(Number(image.gifFrameCount)) || Number(image.gifFrameCount) < 2 || Number(image.gifFrameCount) > 16)) {
    image.result = { ...image.result, loading: false, url: '', error: 'GIF 帧数须为 2–16' }
    return
  }
  if (image.animatedGif && (!Number.isInteger(Number(image.gifFrameDuration)) || Number(image.gifFrameDuration) < 20 || Number(image.gifFrameDuration) > 2000 || Number(image.gifFrameDuration) % 10)) {
    image.result = { ...image.result, loading: false, url: '', error: '每帧时长须为 20–2000 毫秒且为 10 毫秒整数倍' }
    return
  }
  if (image.files.length > 4) {
    image.result = { ...image.result, loading: false, url: '', error: '最多选择 4 张参考图' }
    return
  }
  if (image.files.some(x => x.size > MAX_FILE_SIZE)) {
    image.result = { ...image.result, loading: false, url: '', error: '每张参考图不得超过 12 MB' }
    return
  }
  image.result = { ...image.result, loading: true, url: '', error: '' }
  try {
    const images = await Promise.all(image.files.map(readFileAsBase64))
    const task = await submitTask(image.animatedGif ? 'gif' : 'image', {
      model: image.model,
      prompt: pr,
      n: 1,
      response_format: 'b64_json',
      ...(image.animatedGif
        ? { size: 'auto', output_format: 'gif', frame_count: Number(image.gifFrameCount), frame_duration_ms: Number(image.gifFrameDuration) }
        : { resolution: image.tier }),
      ...(images.length ? { images } : {}),
    })
    image.result = { loading: true, taskId: task.id, status: task.status, url: '', error: '', format: image.animatedGif ? 'gif' : 'png' }
  } catch (error) {
    image.result = { ...image.result, loading: false, url: '', error: imageFailureText(shortError(error)) }
  }
}

export async function loadImagesFolder() {
  try {
    const r = await manage<{ dir?: string; count?: number }>('/local/open-images-dir', { method: 'GET', timeoutMs: 10_000 })
    image.folder.dir = String(r?.dir || '')
    image.folder.count = Number(r?.count || 0)
  } catch {
    /* Host older than this client: the path stays hidden until a restart. */
  }
}

export async function openImagesFolder() {
  image.folder.busy = true
  image.folder.note = ''
  try {
    const r = await manage<{ dir?: string; count?: number; opened?: boolean; error?: string }>('/local/open-images-dir', { method: 'POST', timeoutMs: 15_000 })
    image.folder.dir = String(r?.dir || '')
    image.folder.count = Number(r?.count || 0)
    image.folder.note = r?.opened
      ? `已请求在文件管理器中打开（当前 ${Number(r?.count) || 0} 张图片）。如果没看到窗口，可能被当前窗口挡住或在任务栏；也可以直接复制下面的地址打开。`
      : `无法自动打开：${r?.error || '系统没有可用的文件管理器'}。请复制下面的地址，在资源管理器/访达中粘贴打开。`
  } catch (error) {
    const raw = shortError(error)
    image.folder.note = /未授权|404/.test(raw) ? '管理接口版本不匹配，请重启程序后重试。' : '打开失败：' + raw
  } finally {
    image.folder.busy = false
  }
}