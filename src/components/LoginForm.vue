<script setup>
import { ref, reactive, computed, onMounted, onUnmounted, watch, nextTick, inject } from 'vue'
import {
  Loader2, CheckCircle2, AlertCircle, LogIn, UserPlus,
  Mail, X, KeyRound, Eye, EyeOff, User, ArrowLeft,
  Shield, FileText,
} from '@lucide/vue'
import LegalContent from './LegalContent.vue'

const auth = inject('auth')
const {
  closeLogin, login, register, resetPassword,
  sendVerificationCode, sendResetCode,
} = auth

const siteSettings = inject('siteSettings', null)
const registrationEnabled = computed(() => siteSettings?.registrationEnabled?.value !== false)
const needsSetup = computed(() => auth.needsSetup?.value === true)

// ── Tab state ──────────────────────────────────
const activeTab = ref(auth.loginTab.value) // 'login' | 'register' | 'forgot'

// ── Legal content view ──────────────────────────
const showLegalView = ref(false)
const legalTab = ref('terms') // 'terms' | 'privacy'

function openLegal(tab) {
  legalTab.value = tab
  showLegalView.value = true
}

function closeLegal() {
  showLegalView.value = false
}

// ── Shared state ───────────────────────────────
const formState = ref('idle') // 'idle' | 'loading' | 'success' | 'error'
const errorMsg = ref('')
const successMsg = ref('')
const showPassword = ref(false)
const showConfirmPassword = ref(false)

// ── Login form ─────────────────────────────────
const loginForm = reactive({
  identifier: '',
  password: '',
})

// ── Register form ──────────────────────────────
const registerForm = reactive({
  username: '',
  email: '',
  code: '',
  password: '',
  confirmPassword: '',
})

const agreedToTerms = ref(false)
const shakeAgreement = ref(false)
const codeCooldown = ref(0)
let cooldownTimer = null

// ── Forgot password form ───────────────────────
const forgotStep = ref(1) // 1: enter email, 2: enter code + new password
const forgotForm = reactive({
  email: '',
  code: '',
  password: '',
  confirmPassword: '',
})

// ── Validation ─────────────────────────────────
function validateUsername(val) {
  if (!val.trim()) return '请输入用户名'
  if (val.trim().length < 2) return '用户名至少2个字符'
  if (!/^[a-zA-Z0-9_一-鿿]+$/.test(val)) return '用户名只能包含中英文、数字和下划线'
  return ''
}

function validateEmail(val) {
  if (!val.trim()) return '请输入邮箱地址'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val)) return '邮箱格式不正确'
  return ''
}

function validatePassword(val) {
  if (!val) return '请输入密码'
  if (val.length < 6) return '密码至少6位'
  if (val.length > 64) return '密码不能超过64位'
  return ''
}

function validateCode(val) {
  if (!val.trim()) return '请输入验证码'
  if (!/^\d{6}$/.test(val)) return '验证码为6位数字'
  return ''
}

// ── Login handler ──────────────────────────────
async function handleLogin() {
  errorMsg.value = ''
  if (!loginForm.identifier.trim()) {
    errorMsg.value = '请输入用户名或邮箱'
    return
  }
  if (!loginForm.password) {
    errorMsg.value = '请输入密码'
    return
  }
  if (!agreedToTerms.value) {
    errorMsg.value = '请先阅读并同意免责协议'
    return
  }

  formState.value = 'loading'
  try {
    await new Promise((r) => setTimeout(r, 600)) // slight delay for UX
    await login(loginForm.identifier, loginForm.password)
    formState.value = 'success'
    successMsg.value = `欢迎回来，${auth.currentUser.value}`
    // Auto close after success
    setTimeout(() => {
      handleClose()
    }, 1200)
  } catch (e) {
    formState.value = 'error'
    errorMsg.value = e.message || '登录失败，请重试'
  }
}

// ── Register: send code ────────────────────────
async function handleSendCode() {
  errorMsg.value = ''
  if (!agreedToTerms.value) {
    shakeAgreement.value = true
    setTimeout(() => { shakeAgreement.value = false }, 500)
    return
  }
  const emailErr = validateEmail(registerForm.email)
  if (emailErr) {
    errorMsg.value = emailErr
    return
  }

  try {
    await sendVerificationCode(registerForm.email)
    codeCooldown.value = 60
    cooldownTimer = setInterval(() => {
      codeCooldown.value--
      if (codeCooldown.value <= 0) {
        clearInterval(cooldownTimer)
        cooldownTimer = null
      }
    }, 1000)
    errorMsg.value = ''
  } catch (e) {
    errorMsg.value = e.message || '发送验证码失败'
  }
}

// ── Register handler ───────────────────────────
async function handleRegister() {
  errorMsg.value = ''

  const usernameErr = validateUsername(registerForm.username)
  if (usernameErr) { errorMsg.value = usernameErr; return }

  const emailErr = validateEmail(registerForm.email)
  if (emailErr) { errorMsg.value = emailErr; return }

  // Skip code validation in initial setup mode
  if (!needsSetup.value) {
    const codeErr = validateCode(registerForm.code)
    if (codeErr) { errorMsg.value = codeErr; return }
  }

  const passErr = validatePassword(registerForm.password)
  if (passErr) { errorMsg.value = passErr; return }

  if (registerForm.password !== registerForm.confirmPassword) {
    errorMsg.value = '两次密码输入不一致'
    return
  }
  if (!agreedToTerms.value) {
    errorMsg.value = '请先阅读并同意免责协议'
    return
  }

  formState.value = 'loading'
  try {
    await new Promise((r) => setTimeout(r, 600))
    await register({
      username: registerForm.username,
      email: registerForm.email,
      password: registerForm.password,
      code: needsSetup.value ? '000000' : registerForm.code,  // dummy code for setup
    })
    formState.value = 'success'
    successMsg.value = needsSetup.value ? '超级管理员账户创建成功！' : `注册成功，欢迎 ${auth.currentUser.value}`
    setTimeout(() => {
      handleClose()
    }, 1200)
  } catch (e) {
    formState.value = 'error'
    errorMsg.value = e.message || '注册失败，请重试'
  }
}

// ── Forgot password: send reset code ───────────
async function handleForgotSendCode() {
  errorMsg.value = ''
  const emailErr = validateEmail(forgotForm.email)
  if (emailErr) {
    errorMsg.value = emailErr
    return
  }
  try {
    await sendResetCode(forgotForm.email)
    codeCooldown.value = 60
    cooldownTimer = setInterval(() => {
      codeCooldown.value--
      if (codeCooldown.value <= 0) {
        clearInterval(cooldownTimer)
        cooldownTimer = null
      }
    }, 1000)
    forgotStep.value = 2
    errorMsg.value = ''
  } catch (e) {
    errorMsg.value = e.message || '发送验证码失败'
  }
}

// ── Forgot password: reset ─────────────────────
async function handleResetPassword() {
  errorMsg.value = ''

  const codeErr = validateCode(forgotForm.code)
  if (codeErr) { errorMsg.value = codeErr; return }

  const passErr = validatePassword(forgotForm.password)
  if (passErr) { errorMsg.value = passErr; return }

  if (forgotForm.password !== forgotForm.confirmPassword) {
    errorMsg.value = '两次密码输入不一致'
    return
  }

  formState.value = 'loading'
  try {
    await new Promise((r) => setTimeout(r, 600))
    await resetPassword(forgotForm.email, forgotForm.password, forgotForm.code)
    formState.value = 'success'
    successMsg.value = '密码重置成功，请登录'
    setTimeout(() => {
      resetAll()
      activeTab.value = 'login'
      formState.value = 'idle'
    }, 1500)
  } catch (e) {
    formState.value = 'error'
    errorMsg.value = e.message || '密码重置失败'
  }
}

// ── Helpers ────────────────────────────────────
function resetAll() {
  formState.value = 'idle'
  errorMsg.value = ''
  successMsg.value = ''
  showLegalView.value = false
  showPassword.value = false
  showConfirmPassword.value = false
  agreedToTerms.value = false
  loginForm.identifier = ''
  loginForm.password = ''
  registerForm.username = ''
  registerForm.email = ''
  registerForm.code = ''
  registerForm.password = ''
  registerForm.confirmPassword = ''
  forgotForm.email = ''
  forgotForm.code = ''
  forgotForm.password = ''
  forgotForm.confirmPassword = ''
  forgotStep.value = 1
  codeCooldown.value = 0
  if (cooldownTimer) {
    clearInterval(cooldownTimer)
    cooldownTimer = null
  }
}

function handleClose() {
  resetAll()
  activeTab.value = 'login'
  closeLogin()
}

function switchTab(tab) {
  if (formState.value === 'loading') return
  if (needsSetup.value && tab !== 'register') return  // Force register in setup mode
  if (tab === 'register' && !registrationEnabled.value) return
  resetAll()
  activeTab.value = tab
}

function focusActiveInput() {
  nextTick(() => {
    if (!auth.showModal.value || showLegalView.value || isSuccess.value) return
    const targetId = activeTab.value === 'login'
      ? 'login-id'
      : activeTab.value === 'register'
        ? 'reg-username'
        : forgotStep.value === 1 ? 'forgot-email' : 'forgot-code'
    const el = document.getElementById(targetId)
    if (el && !el.disabled) el.focus()
  })
}

// Sync activeTab with loginTab when modal opens
watch(() => auth.showModal.value, (val) => {
  if (val) {
    activeTab.value = auth.loginTab.value
    // If registration is disabled and user was on register tab, switch to login
    if (!registrationEnabled.value && activeTab.value === 'register') {
      activeTab.value = 'login'
    }
    focusActiveInput()
  }
})

// Watch tab changes to reset form
watch(activeTab, () => {
  formState.value = 'idle'
  errorMsg.value = ''
  successMsg.value = ''
  focusActiveInput()
})

watch(forgotStep, () => focusActiveInput())

watch(showLegalView, (val) => {
  if (!val) focusActiveInput()
})

// Keyboard: Escape to close or go back from legal
function onKeydown(e) {
  if (e.key === 'Escape' && auth.showModal.value) {
    if (showLegalView.value) {
      closeLegal()
    } else {
      handleClose()
    }
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
})

onUnmounted(() => {
  window.removeEventListener('keydown', onKeydown)
  if (cooldownTimer) clearInterval(cooldownTimer)
})

// Computed
const isSubmitting = computed(() => formState.value === 'loading')
const isSuccess = computed(() => formState.value === 'success')
const isError = computed(() => formState.value === 'error')
const codeCooldownText = computed(() =>
  codeCooldown.value > 0 ? `${codeCooldown.value}s` : '获取验证码',
)
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="auth.showModal.value"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      >
        <!-- Overlay backdrop -->
        <div
          class="absolute inset-0 transition-all duration-400"
          style="background-color: rgba(0,0,0,0.55); backdrop-filter: blur(6px);"
        ></div>

        <!-- Dialog card -->
        <div
          class="relative w-full max-w-md transition-all duration-400 border animate-scale-in overflow-hidden"
          :style="{
            backgroundColor: 'var(--bg-card)',
            borderColor: 'var(--border-card)',
            borderRadius: 'var(--radius-lg)',
            boxShadow: 'var(--shadow-card-hover)',
          }"
        >
          <!-- Close button -->
          <button
            @click="handleClose"
            aria-label="关闭对话框"
            class="absolute top-4 right-4 p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70 z-10"
            :style="{ color: 'var(--text-muted)' }"
          >
            <X :size="18" :stroke-width="2" />
          </button>

          <!-- ═══ LEGAL CONTENT VIEW ═══ -->
          <template v-if="showLegalView">
            <div class="flex items-center gap-3 px-6 pt-6 pb-3">
              <button
                @click="closeLegal"
                class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
                :style="{ color: 'var(--text-muted)' }"
              >
                <ArrowLeft :size="16" :stroke-width="2" />
              </button>
              <h3 class="text-base font-bold" :style="{ color: 'var(--text-primary)' }">法律条款</h3>
            </div>
            <!-- Legal tabs -->
            <div class="flex border-b" :style="{ borderColor: 'var(--border-card)' }">
              <button
                @click="legalTab = 'terms'"
                class="flex-1 flex items-center justify-center gap-2 py-3 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
                :style="{ color: legalTab === 'terms' ? 'var(--accent)' : 'var(--text-muted)' }"
              >
                <FileText :size="15" :stroke-width="1.5" />
                服务协议
                <span
                  v-if="legalTab === 'terms'"
                  class="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full"
                  :style="{ backgroundColor: 'var(--accent)' }"
                ></span>
              </button>
              <button
                @click="legalTab = 'privacy'"
                class="flex-1 flex items-center justify-center gap-2 py-3 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
                :style="{ color: legalTab === 'privacy' ? 'var(--accent)' : 'var(--text-muted)' }"
              >
                <Shield :size="15" :stroke-width="1.5" />
                隐私政策
                <span
                  v-if="legalTab === 'privacy'"
                  class="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full"
                  :style="{ backgroundColor: 'var(--accent)' }"
                ></span>
              </button>
            </div>
            <!-- Scrollable legal content -->
            <div class="px-6 sm:px-8 py-5 max-h-[55vh] overflow-y-auto overscroll-contain">
              <LegalContent :mode="legalTab" @switchTab="legalTab = $event" />
            </div>
          </template>

          <!-- ═══ HEADER: Tabs ═══ -->
          <div
            v-if="!showLegalView && activeTab !== 'forgot'"
            class="flex border-b"
            :style="{ borderColor: 'var(--border-card)' }"
          >
            <!-- Setup mode: only show register tab -->
            <template v-if="needsSetup">
              <div class="flex-1 flex items-center justify-center gap-2 py-3.5">
                <Shield :size="16" :stroke-width="2" :color="'var(--accent)'" />
                <span class="text-sm font-bold" :style="{ color: 'var(--accent)' }">创建管理员账户</span>
              </div>
            </template>
            <!-- Normal mode: show login + register tabs -->
            <template v-else>
              <button
                @click="switchTab('login')"
                class="flex-1 flex items-center justify-center gap-2 py-3.5 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
                :style="{
                  color: activeTab === 'login' ? 'var(--accent)' : 'var(--text-muted)',
                }"
              >
                <LogIn :size="16" :stroke-width="2" />
                登录
                <span
                  v-if="activeTab === 'login'"
                  class="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full"
                  :style="{ backgroundColor: 'var(--accent)' }"
                ></span>
              </button>
              <button
                v-if="registrationEnabled"
                @click="switchTab('register')"
                class="flex-1 flex items-center justify-center gap-2 py-3.5 text-sm font-bold transition-all duration-200 cursor-pointer select-none relative"
                :style="{
                  color: activeTab === 'register' ? 'var(--accent)' : 'var(--text-muted)',
                }"
              >
                <UserPlus :size="16" :stroke-width="2" />
                注册
                <span
                  v-if="activeTab === 'register'"
                  class="absolute bottom-0 left-1/4 right-1/4 h-0.5 rounded-full"
                  :style="{ backgroundColor: 'var(--accent)' }"
                ></span>
              </button>
            </template>
          </div>

          <!-- Forgot password header -->
          <div v-if="!showLegalView && activeTab === 'forgot'" class="flex items-center gap-3 px-6 pt-6 pb-3">
            <button
              @click="switchTab('login'); forgotStep = 1;"
              class="p-1.5 rounded-lg cursor-pointer transition-all duration-200 hover:opacity-70"
              :style="{ color: 'var(--text-muted)' }"
            >
              <ArrowLeft :size="16" :stroke-width="2" />
            </button>
            <h3
              class="text-base font-bold"
              :style="{ color: 'var(--text-primary)' }"
            >
              找回密码
            </h3>
          </div>

          <!-- ═══ SUCCESS OVERLAY ═══ -->
          <div
            v-if="!showLegalView && isSuccess"
            class="flex flex-col items-center justify-center py-14 px-6 gap-4 animate-scale-in"
          >
            <div
              class="w-12 h-12 rounded-full flex items-center justify-center"
              style="background-color: rgba(34,197,94,0.12);"
            >
              <CheckCircle2 :size="28" :stroke-width="2" color="#22C55E" />
            </div>
            <p class="text-sm font-bold" :style="{ color: 'var(--text-primary)' }">
              {{ successMsg }}
            </p>
          </div>

          <!-- ═══ LOGIN FORM ═══ -->
          <form
            v-if="!showLegalView && activeTab === 'login' && !isSuccess"
            class="px-6 sm:px-8 pb-8 pt-6 space-y-4"
            @submit.prevent="handleLogin"
          >
            <!-- Identifier -->
            <div class="space-y-1.5">
              <label
                for="login-id"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                用户名 / 邮箱
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <User :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="login-id"
                  v-model="loginForm.identifier"
                  type="text"
                  autocomplete="username"
                  placeholder="用户名或邮箱地址"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-4 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: errorMsg && !isError ? '#EF4444' : 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = errorMsg && !isError ? '#EF4444' : 'var(--border-input-focus)';
                    e.target.style.boxShadow = errorMsg && !isError
                      ? '0 0 0 2px rgba(239,68,68,0.15)'
                      : 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = errorMsg && !isError ? '#EF4444' : 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
              </div>
            </div>

            <!-- Password -->
            <div class="space-y-1.5">
              <div class="flex items-center justify-between">
                <label
                  for="login-pw"
                  class="text-[11px] font-bold uppercase tracking-wider"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  密码
                </label>
                <button
                  type="button"
                  tabindex="-1"
                  @click="switchTab('forgot')"
                  class="text-[11px] font-bold cursor-pointer hover:underline transition-all"
                  :style="{ color: 'var(--accent)' }"
                >
                  忘记密码？
                </button>
              </div>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <KeyRound :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="login-pw"
                  v-model="loginForm.password"
                  :type="showPassword ? 'text' : 'password'"
                  autocomplete="current-password"
                  placeholder="输入密码"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-10 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: errorMsg && !isError ? '#EF4444' : 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = errorMsg && !isError ? '#EF4444' : 'var(--border-input-focus)';
                    e.target.style.boxShadow = errorMsg && !isError
                      ? '0 0 0 2px rgba(239,68,68,0.15)'
                      : 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = errorMsg && !isError ? '#EF4444' : 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
                <button
                  type="button"
                  tabindex="-1"
                  @click="showPassword = !showPassword"
                  class="absolute inset-y-0 right-3 flex items-center cursor-pointer transition-opacity hover:opacity-70"
                  :style="{ color: 'var(--text-muted)' }"
                  :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                >
                  <EyeOff v-if="showPassword" :size="14" :stroke-width="1.5" />
                  <Eye v-else :size="14" :stroke-width="1.5" />
                </button>
              </div>
            </div>

            <!-- Disclaimer -->
            <label class="flex items-start gap-2 cursor-pointer select-none" :class="{ 'animate-shake': shakeAgreement }">
              <input v-model="agreedToTerms" type="checkbox" class="mt-0.5 checkbox-accent shrink-0" />
              <span class="text-[11px] leading-relaxed" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--text-muted)' }">
                我已阅读并同意<span class="font-semibold underline cursor-pointer" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--accent)' }" @click="openLegal('terms')">《服务协议》</span>和<span class="font-semibold underline cursor-pointer" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--accent)' }" @click="openLegal('privacy')">《隐私政策》</span>
              </span>
            </label>

            <!-- Error banner -->
            <div
              v-if="isError || errorMsg"
              role="alert"
              class="flex items-center gap-2 p-3 rounded-lg text-sm font-medium animate-scale-in"
              :style="{
                backgroundColor: isError ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.06)',
                color: '#EF4444',
              }"
            >
              <AlertCircle :size="14" />
              {{ errorMsg }}
            </div>

            <!-- Submit -->
            <button
              type="submit"
              :disabled="isSubmitting || !agreedToTerms"
              class="w-full py-3 px-6 font-bold text-sm uppercase tracking-wider transition-all duration-300 cursor-pointer border select-none flex items-center justify-center gap-2 disabled:cursor-not-allowed rounded-[var(--radius-md)]"
              :style="{
                background: isSubmitting ? 'var(--btn-secondary-bg)' : 'var(--btn-primary-bg)',
                color: isSubmitting ? 'var(--text-muted)' : 'var(--btn-primary-text)',
                borderColor: 'transparent',
              }"
              @mouseenter="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-hover)';
              }"
              @mouseleave="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-bg)';
              }"
            >
              <Loader2
                v-if="isSubmitting"
                :size="16"
                :stroke-width="2"
                class="animate-spin"
                :color="'var(--text-muted)'"
              />
              <LogIn v-else :size="16" :stroke-width="2" />
              <span v-if="isSubmitting">登录中...</span>
              <span v-else>登录</span>
            </button>
          </form>

          <!-- ═══ REGISTER FORM ═══ -->
          <form
            v-if="!showLegalView && activeTab === 'register' && !isSuccess"
            class="px-6 sm:px-8 pb-8 pt-6 space-y-4"
            @submit.prevent="handleRegister"
          >
            <!-- Setup banner -->
            <div
              v-if="needsSetup"
              class="flex items-start gap-2 p-3 rounded-lg text-xs leading-relaxed animate-scale-in"
              :style="{ backgroundColor: 'rgba(99,102,241,0.08)', color: 'var(--accent)' }"
            >
              <Shield :size="14" :stroke-width="2" class="shrink-0 mt-0.5" />
              <span>系统检测到这是首次启动，无需邮箱验证码，直接填写信息即可创建超级管理员账户。</span>
            </div>

            <!-- Username -->
            <div class="space-y-1.5">
              <label
                for="reg-username"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                用户名
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <User :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="reg-username"
                  v-model="registerForm.username"
                  type="text"
                  autocomplete="off"
                  placeholder="2-20位，中英文、数字、下划线"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-4 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
              </div>
            </div>

            <!-- Email + Code -->
            <div class="space-y-1.5">
              <label
                for="reg-email"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                邮箱
              </label>
              <div class="flex gap-2.5">
                <div class="relative flex-1">
                  <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                    <Mail :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                  </div>
                  <input
                    id="reg-email"
                    v-model="registerForm.email"
                    type="email"
                    autocomplete="email"
                    placeholder="admin@example.com"
                    :disabled="isSubmitting"
                    class="w-full pl-9 pr-3 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                    :style="{
                      backgroundColor: 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-input)',
                      borderRadius: 'var(--radius-md)',
                    }"
                    @focus="(e) => {
                      e.target.style.borderColor = 'var(--border-input-focus)';
                      e.target.style.boxShadow = 'var(--shadow-input-focus)';
                    }"
                    @blur="(e) => {
                      e.target.style.borderColor = 'var(--border-input)';
                      e.target.style.boxShadow = 'var(--shadow-input)';
                    }"
                  />
                </div>
                <button
                  v-if="!needsSetup"
                  type="button"
                  :disabled="codeCooldown > 0 || isSubmitting"
                  class="shrink-0 px-3 text-xs font-bold rounded-[var(--radius-md)] transition-all duration-200 cursor-pointer border disabled:opacity-40 disabled:cursor-not-allowed"
                  :style="{
                    backgroundColor: 'var(--btn-secondary-bg)',
                    color: 'var(--btn-secondary-text)',
                    borderColor: 'var(--border-input)',
                  }"
                  @click="handleSendCode"
                  @mouseleave="(e) => {
                    e.target.style.backgroundColor = 'var(--btn-secondary-bg)';
                  }"
                >
                  {{ codeCooldownText }}
                </button>
              </div>
            </div>

            <!-- Verification code (hidden in setup mode) -->
            <div v-if="!needsSetup" class="space-y-1.5">
              <label
                for="reg-code"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                验证码
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <KeyRound :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="reg-code"
                  v-model="registerForm.code"
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  placeholder="6位数字验证码"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-3 py-2.5 text-sm font-mono font-bold text-center tracking-[0.3em] border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
              </div>
              <p v-if="codeCooldown > 0" class="text-[11px] mt-1" :style="{ color: 'var(--text-muted)' }">如未收到验证码，请检查邮箱的 <strong>垃圾邮件/垃圾箱</strong></p>
            </div>

            <!-- Password -->
            <div class="space-y-1.5">
              <label
                for="reg-pw"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                密码
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <KeyRound :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="reg-pw"
                  v-model="registerForm.password"
                  :type="showPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  placeholder="至少6位密码"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-10 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
                <button
                  type="button"
                  tabindex="-1"
                  @click="showPassword = !showPassword"
                  class="absolute inset-y-0 right-3 flex items-center cursor-pointer transition-opacity hover:opacity-70"
                  :style="{ color: 'var(--text-muted)' }"
                  :aria-label="showPassword ? '隐藏密码' : '显示密码'"
                >
                  <EyeOff v-if="showPassword" :size="14" :stroke-width="1.5" />
                  <Eye v-else :size="14" :stroke-width="1.5" />
                </button>
              </div>
            </div>

            <!-- Confirm password -->
            <div class="space-y-1.5">
              <label
                for="reg-cpw"
                class="text-[11px] font-bold uppercase tracking-wider"
                :style="{ color: 'var(--text-muted)' }"
              >
                确认密码
              </label>
              <div class="relative">
                <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                  <KeyRound :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                </div>
                <input
                  id="reg-cpw"
                  v-model="registerForm.confirmPassword"
                  :type="showConfirmPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  placeholder="再次输入密码"
                  :disabled="isSubmitting"
                  class="w-full pl-9 pr-10 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
                <button
                  type="button"
                  tabindex="-1"
                  @click="showConfirmPassword = !showConfirmPassword"
                  class="absolute inset-y-0 right-3 flex items-center cursor-pointer transition-opacity hover:opacity-70"
                  :style="{ color: 'var(--text-muted)' }"
                  :aria-label="showConfirmPassword ? '隐藏密码' : '显示密码'"
                >
                  <EyeOff v-if="showConfirmPassword" :size="14" :stroke-width="1.5" />
                  <Eye v-else :size="14" :stroke-width="1.5" />
                </button>
              </div>
            </div>

            <!-- Disclaimer -->
            <label class="flex items-start gap-2 cursor-pointer select-none" :class="{ 'animate-shake': shakeAgreement }">
              <input v-model="agreedToTerms" type="checkbox" class="mt-0.5 checkbox-accent shrink-0" />
              <span class="text-[11px] leading-relaxed" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--text-muted)' }">
                我已阅读并同意<span class="font-semibold underline cursor-pointer" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--accent)' }" @click="openLegal('terms')">《服务协议》</span>和<span class="font-semibold underline cursor-pointer" :style="{ color: shakeAgreement ? '#EF4444' : 'var(--accent)' }" @click="openLegal('privacy')">《隐私政策》</span>
              </span>
            </label>

            <!-- Error banner -->
            <div
              v-if="isError || errorMsg"
              role="alert"
              class="flex items-center gap-2 p-3 rounded-lg text-sm font-medium animate-scale-in"
              :style="{
                backgroundColor: isError ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.06)',
                color: '#EF4444',
              }"
            >
              <AlertCircle :size="14" />
              {{ errorMsg }}
            </div>

            <!-- Submit -->
            <button
              type="submit"
              :disabled="isSubmitting || !agreedToTerms"
              class="w-full py-3 px-6 font-bold text-sm uppercase tracking-wider transition-all duration-300 cursor-pointer border select-none flex items-center justify-center gap-2 disabled:cursor-not-allowed rounded-[var(--radius-md)]"
              :style="{
                background: isSubmitting ? 'var(--btn-secondary-bg)' : 'var(--btn-primary-bg)',
                color: isSubmitting ? 'var(--text-muted)' : 'var(--btn-primary-text)',
                borderColor: 'transparent',
              }"
              @mouseenter="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-hover)';
              }"
              @mouseleave="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-bg)';
              }"
            >
              <Loader2
                v-if="isSubmitting"
                :size="16"
                :stroke-width="2"
                class="animate-spin"
                :color="'var(--text-muted)'"
              />
              <Shield v-if="needsSetup && !isSubmitting" :size="16" :stroke-width="2" />
              <UserPlus v-else-if="!needsSetup && !isSubmitting" :size="16" :stroke-width="2" />
              <span v-if="isSubmitting">注册中...</span>
              <span v-else>{{ needsSetup ? '创建超级管理员账户' : '注册' }}</span>
            </button>
          </form>

          <!-- ═══ FORGOT PASSWORD FORM ═══ -->
          <form
            v-if="!showLegalView && activeTab === 'forgot' && !isSuccess"
            class="px-6 sm:px-8 pb-8 pt-3 space-y-4"
            @submit.prevent="forgotStep === 1 ? handleForgotSendCode() : handleResetPassword()"
          >
            <!-- Step 1: Enter email -->
            <template v-if="forgotStep === 1">
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                输入注册邮箱，我们将发送验证码以重置密码。
              </p>
              <div class="space-y-1.5">
                <label
                  for="forgot-email"
                  class="text-[11px] font-bold uppercase tracking-wider"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  注册邮箱
                </label>
                <div class="relative">
                  <div class="absolute inset-y-0 left-3 flex items-center pointer-events-none">
                    <Mail :size="14" :stroke-width="1.5" :color="'var(--text-muted)'" />
                  </div>
                  <input
                    id="forgot-email"
                    v-model="forgotForm.email"
                    type="email"
                    autocomplete="email"
                    placeholder="admin@example.com"
                    :disabled="isSubmitting"
                    class="w-full pl-9 pr-4 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                    :style="{
                      backgroundColor: 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-input)',
                      borderRadius: 'var(--radius-md)',
                    }"
                    @focus="(e) => {
                      e.target.style.borderColor = 'var(--border-input-focus)';
                      e.target.style.boxShadow = 'var(--shadow-input-focus)';
                    }"
                    @blur="(e) => {
                      e.target.style.borderColor = 'var(--border-input)';
                      e.target.style.boxShadow = 'var(--shadow-input)';
                    }"
                  />
                </div>
              </div>
            </template>

            <!-- Step 2: Code + new password -->
            <template v-else>
              <p class="text-xs leading-relaxed" :style="{ color: 'var(--text-muted)' }">
                验证码已发送至 <strong>{{ forgotForm.email }}</strong>，请输入验证码并设置新密码。
              </p>

              <div class="space-y-1.5">
                <label
                  for="forgot-code"
                  class="text-[11px] font-bold uppercase tracking-wider"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  验证码
                </label>
                <div class="flex items-center gap-2">
                  <input
                    id="forgot-code"
                    v-model="forgotForm.code"
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    autocomplete="one-time-code"
                    placeholder="6位数字验证码"
                    :disabled="isSubmitting"
                    class="flex-1 px-4 py-2.5 text-sm font-mono font-bold text-center tracking-[0.3em] border transition-all duration-300 outline-none disabled:opacity-50"
                    :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
                <button
                  type="button"
                  :disabled="codeCooldown > 0 || isSubmitting"
                  class="shrink-0 px-3 py-2.5 text-xs font-bold rounded-[var(--radius-md)] transition-all duration-200 cursor-pointer border disabled:opacity-40 disabled:cursor-not-allowed"
                  :style="{
                    backgroundColor: 'var(--btn-secondary-bg)',
                    color: 'var(--btn-secondary-text)',
                    borderColor: 'var(--border-input)',
                  }"
                  @click="handleForgotSendCode"
                >
                  {{ codeCooldownText }}
                </button>
              </div>
              <p v-if="codeCooldown > 0" class="text-[11px] mt-1" :style="{ color: 'var(--text-muted)' }">如未收到验证码，请检查邮箱的 <strong>垃圾邮件/垃圾箱</strong></p>
            </div>

              <div class="space-y-1.5">
                <label
                  for="forgot-pw"
                  class="text-[11px] font-bold uppercase tracking-wider"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  新密码
                </label>
                <div class="relative">
                  <input
                    id="forgot-pw"
                    v-model="forgotForm.password"
                    :type="showPassword ? 'text' : 'password'"
                    autocomplete="new-password"
                    placeholder="至少6位新密码"
                    :disabled="isSubmitting"
                    class="w-full px-4 pr-10 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                    :style="{
                      backgroundColor: 'var(--bg-input)',
                      color: 'var(--text-primary)',
                      borderColor: 'var(--border-input)',
                      borderRadius: 'var(--radius-md)',
                    }"
                    @focus="(e) => {
                      e.target.style.borderColor = 'var(--border-input-focus)';
                      e.target.style.boxShadow = 'var(--shadow-input-focus)';
                    }"
                    @blur="(e) => {
                      e.target.style.borderColor = 'var(--border-input)';
                      e.target.style.boxShadow = 'var(--shadow-input)';
                    }"
                  />
                  <button
                    type="button"
                    @click="showPassword = !showPassword"
                    class="absolute inset-y-0 right-3 flex items-center cursor-pointer transition-opacity hover:opacity-70"
                    :style="{ color: 'var(--text-muted)' }"
                  >
                    <EyeOff v-if="showPassword" :size="14" :stroke-width="1.5" />
                    <Eye v-else :size="14" :stroke-width="1.5" />
                  </button>
                </div>
              </div>

              <div class="space-y-1.5">
                <label
                  for="forgot-cpw"
                  class="text-[11px] font-bold uppercase tracking-wider"
                  :style="{ color: 'var(--text-muted)' }"
                >
                  确认新密码
                </label>
                <input
                  id="forgot-cpw"
                  v-model="forgotForm.confirmPassword"
                  :type="showPassword ? 'text' : 'password'"
                  autocomplete="new-password"
                  placeholder="再次输入新密码"
                  :disabled="isSubmitting"
                  class="w-full px-4 py-2.5 text-sm font-medium border transition-all duration-300 outline-none disabled:opacity-50"
                  :style="{
                    backgroundColor: 'var(--bg-input)',
                    color: 'var(--text-primary)',
                    borderColor: 'var(--border-input)',
                    borderRadius: 'var(--radius-md)',
                  }"
                  @focus="(e) => {
                    e.target.style.borderColor = 'var(--border-input-focus)';
                    e.target.style.boxShadow = 'var(--shadow-input-focus)';
                  }"
                  @blur="(e) => {
                    e.target.style.borderColor = 'var(--border-input)';
                    e.target.style.boxShadow = 'var(--shadow-input)';
                  }"
                />
              </div>
            </template>

            <!-- Error banner -->
            <div
              v-if="isError || errorMsg"
              role="alert"
              class="flex items-center gap-2 p-3 rounded-lg text-sm font-medium animate-scale-in"
              :style="{
                backgroundColor: isError ? 'rgba(239,68,68,0.08)' : 'rgba(239,68,68,0.06)',
                color: '#EF4444',
              }"
            >
              <AlertCircle :size="14" />
              {{ errorMsg }}
            </div>

            <!-- Submit -->
            <button
              type="submit"
              :disabled="isSubmitting"
              class="w-full py-3 px-6 font-bold text-sm uppercase tracking-wider transition-all duration-300 cursor-pointer border select-none flex items-center justify-center gap-2 disabled:cursor-not-allowed rounded-[var(--radius-md)]"
              :style="{
                background: isSubmitting ? 'var(--btn-secondary-bg)' : 'var(--btn-primary-bg)',
                color: isSubmitting ? 'var(--text-muted)' : 'var(--btn-primary-text)',
                borderColor: 'transparent',
              }"
              @mouseenter="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-hover)';
              }"
              @mouseleave="(e) => {
                if (!isSubmitting) e.target.style.background = 'var(--btn-primary-bg)';
              }"
            >
              <Loader2
                v-if="isSubmitting"
                :size="16"
                :stroke-width="2"
                class="animate-spin"
                :color="'var(--text-muted)'"
              />
              <span v-if="isSubmitting && forgotStep === 1">发送中...</span>
              <span v-else-if="isSubmitting">重置中...</span>
              <span v-else-if="forgotStep === 1">发送验证码</span>
              <span v-else>重置密码</span>
            </button>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
/* Modal transition */
.modal-enter-active,
.modal-leave-active {
  transition: opacity 0.3s ease;
}
.modal-enter-active > :last-child,
.modal-leave-active > :last-child {
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.25s ease;
}

.modal-enter-from,
.modal-leave-to {
  opacity: 0;
}
.modal-enter-from > :last-child {
  transform: scale(0.92) translateY(20px);
  opacity: 0;
}
.modal-leave-to > :last-child {
  transform: scale(0.95) translateY(10px);
  opacity: 0;
}

@keyframes shake {
  0%, 100% { transform: translateX(0); }
  20% { transform: translateX(-4px); }
  40% { transform: translateX(4px); }
  60% { transform: translateX(-3px); }
  80% { transform: translateX(3px); }
}
.animate-shake {
  animation: shake 0.4s ease;
}
</style>
