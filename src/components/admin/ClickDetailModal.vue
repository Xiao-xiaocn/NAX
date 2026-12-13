<script setup>
import { ref, computed, watch } from 'vue'
import { X, Loader2, MousePointerClick, Globe, Calendar } from '@lucide/vue'

const props = defineProps({
  link: { type: Object, required: true },
})

const emit = defineEmits(['close'])

const clicks = ref([])
const loading = ref(true)
const total = ref(0)
const dailyTimeline = ref([])
const error = ref('')

async function fetchDetail() {
  loading.value = true
  error.value = ''
  try {
    const token = localStorage.getItem('nax-session')
    const s = token ? JSON.parse(token) : null
    const res = await fetch(`/api/admin/clicks/per-link/${encodeURIComponent(props.link.id)}?limit=30`, {
      headers: s?.token ? { Authorization: `Bearer ${s.token}` } : {},
    })
    if (!res.ok) throw new Error('Failed to fetch')
    const data = await res.json()
    clicks.value = data.clicks || []
    total.value = data.total || 0
    dailyTimeline.value = data.dailyTimeline || []
  } catch (err) {
    error.value = err.message
  } finally {
    loading.value = false
  }
}

function formatDate(d) {
  if (!d) return ''
  return new Date(d).toLocaleString('zh-CN', {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  })
}

function formatDateShort(d) {
  if (!d) return ''
  return new Date(d).toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}

// 补齐最近 7 天（接口仅返回有点击的日期）
const trendDays = computed(() => {
  const map = new Map(dailyTimeline.value.map(d => [d.date, d.count]))
  const days = []
  const today = new Date()
  for (let i = 6; i >= 0; i--) {
    const dt = new Date(today)
    dt.setDate(today.getDate() - i)
    const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
    days.push({ date: key, count: map.get(key) || 0 })
  }
  return days
})

const maxDailyCount = computed(() =>
  Math.max(1, ...trendDays.value.map(d => d.count)),
)

watch(() => props.link, fetchDetail, { immediate: true })
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div class="fixed inset-0 transition-opacity duration-300" :style="{ backgroundColor: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)' }"></div>

      <div class="relative w-full max-w-2xl rounded-[var(--radius-xl)] border shadow-xl animate-scale-in z-10 flex flex-col"
        style="max-height: 85vh"
        :style="{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-card)', boxShadow: 'var(--shadow-card-hover)' }">
        <!-- Header -->
        <div class="flex items-center justify-between px-6 pt-5 pb-2 shrink-0">
          <div class="flex items-center gap-2.5 min-w-0">
            <MousePointerClick :size="16" :stroke-width="1.5" :color="'var(--accent)'" />
            <div class="min-w-0">
              <h3 class="text-sm font-black uppercase tracking-wider truncate" :style="{ color: 'var(--text-primary)' }">
                {{ link.title }} — 点击追踪
              </h3>
              <p class="text-[10px] truncate" :style="{ color: 'var(--text-muted)' }">{{ link.url }}</p>
            </div>
          </div>
          <div class="flex items-center gap-3">
            <span class="text-[10px] font-mono font-bold px-2 py-1 rounded-md" :style="{ backgroundColor: 'var(--bg-badge)', color: 'var(--text-primary)' }">
              {{ total }} 次点击
            </span>
            <button @click="emit('close')" class="p-1 rounded-lg cursor-pointer hover:opacity-70 transition-opacity"
              :style="{ color: 'var(--text-muted)' }" aria-label="关闭">
              <X :size="16" :stroke-width="2" />
            </button>
          </div>
        </div>

        <!-- Content -->
        <div class="overflow-y-auto px-6 py-4 no-scrollbar-form flex-1 space-y-4">
          <!-- Loading -->
          <div v-if="loading" class="flex items-center justify-center py-12 gap-2">
            <Loader2 :size="16" :stroke-width="1.5" class="animate-spin" :color="'var(--text-muted)'" />
            <span class="text-xs" :style="{ color: 'var(--text-muted)' }">加载中...</span>
          </div>

          <!-- Error -->
          <div v-else-if="error" class="text-xs text-center py-8" style="color: #EF4444">{{ error }}</div>

          <template v-else>
            <!-- Daily timeline -->
            <div v-if="total > 0" class="space-y-2">
              <div class="flex items-center gap-1.5">
                <Calendar :size="11" :stroke-width="1.5" :color="'var(--text-muted)'" />
                <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">7日趋势</span>
              </div>
              <div class="flex items-end gap-1.5 h-16">
                <div v-for="(day, i) in trendDays" :key="day.date" class="flex-1 flex flex-col items-center gap-1 min-w-0">
                  <span class="text-[9px] font-mono tabular-nums" :style="{ color: day.count > 0 ? 'var(--text-secondary)' : 'var(--text-muted)' }">{{ day.count }}</span>
                  <div class="w-full rounded-t-md transition-all min-h-[2px]"
                    :style="{ height: Math.max(2, Math.round((day.count / maxDailyCount) * 100)) + '%', backgroundColor: day.count > 0 ? 'var(--accent)' : 'var(--border-color)', opacity: day.count > 0 ? 0.7 : 0.3 }"></div>
                  <span class="text-[8px] font-medium whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">{{ formatDateShort(day.date) }}</span>
                </div>
              </div>
            </div>

            <!-- Click records table -->
            <div v-if="clicks.length > 0" class="space-y-1.5">
              <span class="text-[10px] font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">最近访问记录</span>
              <div class="rounded-lg border overflow-hidden" :style="{ borderColor: 'var(--border-card)' }">
                <table class="w-full text-left text-[11px]">
                  <thead :style="{ backgroundColor: 'var(--admin-chrome)' }">
                    <tr>
                      <th class="px-3 py-2 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">IP</th>
                      <th class="px-3 py-2 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">国家</th>
                      <th class="px-3 py-2 font-bold uppercase tracking-wider hidden sm:table-cell" :style="{ color: 'var(--text-muted)' }">用户</th>
                      <th class="px-3 py-2 font-bold uppercase tracking-wider" :style="{ color: 'var(--text-muted)' }">时间</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="click in clicks" :key="click.id" class="border-t transition-colors" :style="{ borderColor: 'var(--border-card)' }">
                      <td class="px-3 py-2 font-mono" :style="{ color: 'var(--text-secondary)' }">{{ click.ip_address }}</td>
                      <td class="px-3 py-2">
                        <span v-if="click.country" class="px-1.5 py-0.5 rounded text-[10px] font-semibold"
                          :style="{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }">{{ click.country }}</span>
                        <span v-else :style="{ color: 'var(--text-muted)' }">—</span>
                      </td>
                      <td class="px-3 py-2 hidden sm:table-cell" :style="{ color: click.username ? 'var(--text-primary)' : 'var(--text-muted)' }">
                        {{ click.username || '匿名' }}
                      </td>
                      <td class="px-3 py-2 whitespace-nowrap" :style="{ color: 'var(--text-muted)' }">{{ formatDate(click.created_at) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <!-- Empty -->
            <div v-if="clicks.length === 0" class="text-center py-8 text-xs" :style="{ color: 'var(--text-muted)' }">
              暂无该链接的点击记录
            </div>
          </template>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style>
.no-scrollbar-form {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.no-scrollbar-form::-webkit-scrollbar {
  display: none;
}
</style>

<style scoped>
.animate-scale-in {
  animation: scaleIn 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}
@keyframes scaleIn {
  from { opacity: 0; transform: scale(0.95) translateY(-8px); }
  to { opacity: 1; transform: scale(1) translateY(0); }
}
</style>
