<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Shield, FileText } from '@lucide/vue'
import LegalContent from '../components/LegalContent.vue'

const route = useRoute()
const router = useRouter()

const mode = computed(() => route.query.mode || 'terms')
const isTerms = computed(() => mode.value === 'terms')
const isPrivacy = computed(() => mode.value === 'privacy')

function switchMode(newMode) {
  router.replace({ query: { mode: newMode } })
}
</script>

<template>
  <div class="max-w-3xl mx-auto py-8">
    <!-- Back button -->
    <button
      @click="router.back()"
      class="flex items-center gap-2 text-xs font-bold uppercase tracking-wider mb-8 cursor-pointer transition-opacity hover:opacity-70"
      :style="{ color: 'var(--text-muted)' }"
    >
      <ArrowLeft :size="14" :stroke-width="2" />
      返回上一页
    </button>

    <!-- Tabs -->
    <div class="flex border-b mb-8" :style="{ borderColor: 'var(--border-card)' }">
      <button
        @click="switchMode('terms')"
        class="flex items-center gap-2 px-5 py-3 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
        :style="{ color: isTerms ? 'var(--accent)' : 'var(--text-muted)' }"
      >
        <FileText :size="15" :stroke-width="1.5" />
        服务协议
        <span
          v-if="isTerms"
          class="absolute bottom-0 left-2 right-2 h-0.5 rounded-full"
          :style="{ backgroundColor: 'var(--accent)' }"
        ></span>
      </button>
      <button
        @click="switchMode('privacy')"
        class="flex items-center gap-2 px-5 py-3 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
        :style="{ color: isPrivacy ? 'var(--accent)' : 'var(--text-muted)' }"
      >
        <Shield :size="15" :stroke-width="1.5" />
        隐私政策
        <span
          v-if="isPrivacy"
          class="absolute bottom-0 left-2 right-2 h-0.5 rounded-full"
          :style="{ backgroundColor: 'var(--accent)' }"
        ></span>
      </button>
    </div>

    <LegalContent :mode="mode" @switchTab="switchMode" />
  </div>
</template>
