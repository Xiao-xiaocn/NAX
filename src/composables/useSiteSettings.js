import { ref } from 'vue'

// .env build-time defaults — single source of truth for fallback values
const ENV_SITE_NAME = import.meta.env.VITE_SITE_NAME || '极客全栈导航站'
const ENV_SITE_TAGLINE = import.meta.env.VITE_SITE_TAGLINE || '开发者高效资源索引'

// Restore cached branding to prevent flash (API response updates afterwards)
function getCached(key, fallback) {
  try { return localStorage.getItem(key) || fallback } catch { return fallback }
}

// Module-level reactive state (shared across components)
// Initialized from localStorage cache to prevent flash on page load
const siteName = ref(getCached('nax-site-name', ENV_SITE_NAME))
const siteTagline = ref(getCached('nax-site-tagline', ENV_SITE_TAGLINE))
const siteIcon = ref('')
const defaultTheme = ref('apple')
const defaultLightTheme = ref('apple')
const defaultDarkTheme = ref('midnight')
const searchEnabled = ref(true)
const registrationEnabled = ref(true)
const userCustomizationEnabled = ref(true)
const userHideDefaultNavEnabled = ref(true)
const leaderboardVisibility = ref('public')
const loaded = ref(false)

/**
 * Fetch public site settings from the API.
 */
async function fetchSiteSettings() {
  try {
    const res = await fetch('/api/clicks/settings/public')
    if (!res.ok) return
    const data = await res.json()
    siteName.value = data.site_name || ENV_SITE_NAME
    siteTagline.value = data.site_tagline || ENV_SITE_TAGLINE
    siteIcon.value = data.site_icon || ''
    defaultTheme.value = data.default_theme || 'apple'
    defaultLightTheme.value = data.default_light_theme || 'apple'
    defaultDarkTheme.value = data.default_dark_theme || 'midnight'
    searchEnabled.value = data.search_enabled !== false
    registrationEnabled.value = data.registration_enabled !== false
    userCustomizationEnabled.value = data.user_customization_enabled !== false
    userHideDefaultNavEnabled.value = data.user_hide_default_nav_enabled !== false
    leaderboardVisibility.value = data.leaderboard_visibility || 'public'
    loaded.value = true
    // Cache for next page load (prevents flash)
    localStorage.setItem('nax-site-tagline', siteTagline.value)
    localStorage.setItem('nax-site-name', siteName.value)
  } catch {
    // Keep defaults on error
    siteName.value = ENV_SITE_NAME
    siteTagline.value = ENV_SITE_TAGLINE
  }
}

/**
 * Apply site branding to the document (title, favicon, meta).
 */
function applyBranding() {
  // Title = tagline only (site name shown in StatusBar, not in tab title)
  const title = siteTagline.value || siteName.value || ENV_SITE_TAGLINE
  document.title = title
  // Keep caches in sync
  localStorage.setItem('nax-site-tagline', title)
  localStorage.setItem('nax-site-name', siteName.value || ENV_SITE_NAME)

  // Meta description
  const metaDesc = document.querySelector('meta[name="description"]')
  if (metaDesc) {
    const desc = `${siteName.value || ENV_SITE_NAME} — ${title}`
    metaDesc.setAttribute('content', desc)
  }

  // Favicon
  if (siteIcon.value) {
    let favicon = document.querySelector('link[rel="icon"]')
    if (!favicon) {
      favicon = document.createElement('link')
      favicon.rel = 'icon'
      document.head.appendChild(favicon)
    }
    favicon.href = siteIcon.value
  }
}

export function useSiteSettings() {
  return {
    siteName,
    siteTagline,
    siteIcon,
    defaultTheme,
    defaultLightTheme,
    defaultDarkTheme,
    searchEnabled,
    registrationEnabled,
    userCustomizationEnabled,
    userHideDefaultNavEnabled,
    leaderboardVisibility,
    loaded,
    fetchSiteSettings,
    applyBranding,
  }
}
