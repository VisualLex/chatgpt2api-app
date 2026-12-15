<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Download, FolderOpen, RefreshCw, Sparkles, X } from 'lucide-vue-next'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import CopyField from '@/components/CopyField.vue'
import PageHeader from '@/components/PageHeader.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { TASK_STATUSES, taskKind } from '@/lib/tasks'
import {
  GIF_MODELS,
  generate,
  image,
  imageModelOptions,
  loadGifCapability,
  loadImageModels,
  loadImagePreferences,
  loadImagesFolder,
  openImagesFolder,
  saveImagePreferences,
  setAnimatedGif,
  setImageFiles,
} from '@/stores/image'
import { restoreLastImageTask } from '@/stores/taskTracker'
import { openHistoryDetail } from '@/stores/history'
import { shell } from '@/stores/shell'

const fileInput = ref<HTMLInputElement | null>(null)
const thumbUrls = ref<string[]>([])

function syncThumbs() {
  for (const url of thumbUrls.value) URL.revokeObjectURL(url)
  thumbUrls.value = image.files.map(file => URL.createObjectURL(file))
}

function pickFiles(event: Event) {
  const input = event.target as HTMLInputElement
  setImageFiles(Array.from(input.files ?? []))
  input.value = ''
  syncThumbs()
}

function removeFile(index: number) {
  setImageFiles(image.files.filter((_, i) => i !== index))
  syncThumbs()
}

onMounted(() => {
  void loadImagesFolder()
  void loadImagePreferences()
  void loadImageModels()
  void loadGifCapability()
  if (!image.taskRestored) {
    image.taskRestored = true
    void restoreLastImageTask()
  }
  syncThumbs()
})

onBeforeUnmount(() => {
  for (const url of thumbUrls.value) URL.revokeObjectURL(url)
})

const downloadName = computed(() => 'chatgpt2api-image.' + (['png', 'jpg', 'webp', 'gif'].includes(image.result.format) ? image.result.format : 'png'))
</script>

<template>
  <div class="grid gap-4">
    <PageHeader title="图片生成" description="调用本机号池的生图服务，一次生成一张图。" />

    <div class="grid gap-4 xl:grid-cols-[1fr_420px]">
      <Card class="rounded-xl">
        <CardHeader class="px-5 pt-4"><CardTitle class="flex items-center gap-1.5 text-[14px] font-semibold"><Sparkles :stroke-width="1.75" class="size-4" />创建生图任务</CardTitle></CardHeader>
        <CardContent class="grid gap-3 px-5 pb-5">
          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">提示词</Label>
            <Textarea v-model="image.prompt" :rows="5" aria-label="提示词" />
            <p class="text-[12px] leading-5 text-muted-foreground">
              提示：真实人物写真、性感或身体特写类描述容易被上游安全策略拒绝并返回 400；插画、水彩、景物或虚构角色更稳定。
            </p>
          </div>

          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">生成模型</Label>
            <div class="flex flex-wrap items-center gap-2">
              <Select v-model="image.model">
                <SelectTrigger class="w-[240px]" aria-label="生成模型"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem v-for="model in imageModelOptions()" :key="model" :value="model">{{ model }}</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" :disabled="image.models.loading" @click="loadImageModels()">
                <RefreshCw :stroke-width="1.75" class="size-3.5" />
                {{ image.models.loading ? '刷新中…' : '刷新模型' }}
              </Button>
            </div>
            <p v-if="image.models.error" class="text-[12px] leading-5 text-muted-foreground">模型列表：{{ image.models.error }}</p>
          </div>

          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">分辨率档位</Label>
            <div class="flex flex-wrap items-center gap-2">
              <Select v-model="image.tier">
                <SelectTrigger class="w-[140px]" aria-label="分辨率档位"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="auto">自动</SelectItem>
                  <SelectItem value="1k">1K</SelectItem>
                  <SelectItem value="2k">2K</SelectItem>
                  <SelectItem value="4k">4K</SelectItem>
                </SelectContent>
              </Select>
              <Button size="sm" variant="outline" :disabled="image.prefs.saving" @click="saveImagePreferences()">
                {{ image.prefs.saving ? '保存中…' : '保存为默认' }}
              </Button>
            </div>
            <p class="text-[12px] leading-5 text-muted-foreground">
              不保存图片比例。提示词中明确写出 16:9、9:16、1:1 等比例后，会结合当前档位生成目标尺寸；未指定比例时使用后端自动尺寸。上游模型可能不支持某些高分辨率组合。
            </p>
            <Alert v-if="image.prefs.error" variant="destructive">
              <AlertDescription>{{ image.prefs.error }}</AlertDescription>
            </Alert>
            <div v-if="image.prefs.message" role="status" class="rounded-lg border border-status-info-line bg-status-info-bg px-3 py-2 text-[12px] text-status-info">
              {{ image.prefs.message }}
            </div>
          </div>

          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">动图 GIF</Label>
            <Label class="flex w-fit items-center gap-2 text-[13px]">
              <Switch :model-value="image.animatedGif" aria-label="动图 GIF" @update:model-value="setAnimatedGif($event === true)" />
              生成 GIF 动画（号池）
            </Label>
            <template v-if="image.animatedGif">
              <p class="text-[12px] leading-5 text-muted-foreground">
                {{ image.gifCapability.enabled
                  ? 'GIF 由现有 ChatGPT 号池账号通过生图会话生成；是否成功取决于上游账号、模型是否开放 GIF 能力。'
                  : '号池 GIF 通道尚未就绪，请重启程序并确认本地后端运行正常；不需要官方 API Key。' }}
              </p>
              <div class="flex flex-wrap items-center gap-3">
                <div class="grid gap-1">
                  <Label class="text-[12px] font-medium text-muted-foreground">帧数（2–16）</Label>
                  <Input v-model="image.gifFrameCount" type="number" :min="2" :max="16" :step="1" class="w-[110px]" aria-label="GIF 帧数" />
                </div>
                <div class="grid gap-1">
                  <Label class="text-[12px] font-medium text-muted-foreground">每帧时长（毫秒）</Label>
                  <Input v-model="image.gifFrameDuration" type="number" :min="20" :max="2000" :step="10" class="w-[130px]" aria-label="GIF 每帧时长" />
                </div>
              </div>
            </template>
          </div>

          <div class="grid gap-1.5">
            <Label class="text-[12px] font-medium text-muted-foreground">参考图片（最多 4 张，可不选）</Label>
            <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" multiple class="hidden" aria-label="参考图片" @change="pickFiles" />
            <div class="flex items-center gap-2">
              <Button size="sm" variant="outline" @click="fileInput?.click()">选择参考图片</Button>
              <span class="text-[12px] text-muted-foreground">
                {{ image.files.length ? `已选择 ${image.files.length} 张参考图；每张最大 12MB。` : '不选择图片则走文生图；选择参考图则走图片编辑接口。' }}
              </span>
            </div>
            <Alert v-if="image.missingReferenceFiles" variant="destructive">
              <AlertDescription>原任务的参考图片未完整保存，请重新选择参考图片。</AlertDescription>
            </Alert>
            <div v-if="image.files.length" class="flex flex-wrap gap-2">
              <div v-for="(file, index) in image.files" :key="file.name + index" class="relative">
                <img :src="thumbUrls[index]" :alt="file.name" class="size-16 rounded-lg border object-cover" />
                <Button
                  size="icon"
                  variant="secondary"
                  class="absolute -right-1.5 -top-1.5 size-5 rounded-full"
                  aria-label="移除参考图"
                  @click="removeFile(index)"
                >
                  <X :stroke-width="1.75" class="size-3" />
                </Button>
              </div>
            </div>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <Button :disabled="image.result.loading" @click="generate()">
              {{ image.result.loading
                ? (image.result.status === 'queued' ? '任务排队中…' : '正在生成…')
                : (image.animatedGif ? '生成 GIF 动画' : '生成一张图片') }}
            </Button>
            <Button variant="outline" :disabled="image.folder.busy" title="在本机文件管理器中打开后端按日期保存历史图片的目录" @click="openImagesFolder()">
              <FolderOpen :stroke-width="1.75" class="size-3.5" />
              {{ image.folder.busy ? '正在打开…' : '打开历史图片文件夹' }}
            </Button>
          </div>
          <p v-if="image.folder.note" class="text-[12px] leading-5 text-muted-foreground">{{ image.folder.note }}</p>
          <CopyField v-if="image.folder.dir" :value="image.folder.dir" copy-id="folder-path" label="复制地址" />
          <p class="text-[12px] leading-5 text-muted-foreground">
            成功后图片会自动按 年/月/日 保存在本机后端数据目录；如果系统没有弹出文件管理器，直接复制上面的地址粘贴到资源管理器/访达即可。
          </p>
        </CardContent>
      </Card>

      <Card class="h-fit rounded-xl">
        <CardHeader class="px-5 pt-4"><CardTitle class="text-[14px] font-semibold">生成结果</CardTitle></CardHeader>
        <CardContent class="grid gap-3 px-5 pb-5">
          <div v-if="image.result.taskId" class="flex flex-wrap items-center gap-2">
            <StatusBadge :kind="taskKind({ status: image.result.status })">{{ TASK_STATUSES[image.result.status] ?? '已提交' }}</StatusBadge>
            <Button size="sm" variant="outline" @click="shell.tab = 'history'; openHistoryDetail(image.result.taskId)">查看任务</Button>
            <span class="text-[12px] text-muted-foreground">可关闭网页，稍后在历史任务中查看。</span>
          </div>
          <Alert v-if="image.result.error" variant="destructive">
            <AlertDescription class="whitespace-pre-wrap">{{ image.result.error }}</AlertDescription>
          </Alert>
          <div v-if="image.result.url" class="grid gap-2">
            <img :src="image.result.url" alt="生成结果" class="w-full rounded-lg border" />
            <Button as="a" variant="outline" size="sm" class="w-fit" :href="image.result.url" :download="downloadName">
              <Download :stroke-width="1.75" class="size-3.5" />
              下载图片
            </Button>
          </div>
          <div v-else class="grid gap-2">
            <div v-if="image.result.loading" class="aspect-square w-full animate-pulse rounded-lg bg-muted" role="status" />
            <div v-else class="grid aspect-square w-full place-items-center rounded-lg border border-dashed px-4 text-center text-[12px] text-muted-foreground">
              生成完成后图片显示在这里
            </div>
            <p v-if="image.result.loading" class="text-[12px] text-muted-foreground">正在等待后端生成结果…</p>
          </div>
        </CardContent>
      </Card>
    </div>
  </div>
</template>