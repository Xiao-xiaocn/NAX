import { ref } from 'vue'

// Module-level reactive state (shared across components)
const siteName = ref('')
const siteTagline = ref('')
const siteIcon = ref('')
const defaultTheme = ref('apple')
const searchEnabled = ref(true)
const registrationEnabled = ref(true)
const userCustomizationEnabled = ref(true)
const leaderboardVisibility = ref('public')
const loaded = ref(false)

const DEFAULT_SITE_NAME = '极客全栈导航站'
const DEFAULT_TAGLINE = '开发者高效资源索引'

/**
 * Fetch public site settings from the API.
 */
async function fetchSiteSettings() {
  try {
    const res = await fetch('/api/clicks/settings/public')
    if (!res.ok) return
    const data = await res.json()
    siteName.value = data.site_name || DEFAULT_SITE_NAME
    siteTagline.value = data.site_tagline || DEFAULT_TAGLINE
    siteIcon.value = data.site_icon || ''
    defaultTheme.value = data.default_theme || 'apple'
    searchEnabled.value = data.search_enabled !== false
    registrationEnabled.value = data.registration_enabled !== false
    userCustomizationEnabled.value = data.user_customization_enabled !== false
    leaderboardVisibility.value = data.leaderboard_visibility || 'public'
    loaded.value = true
  } catch {
    // Keep defaults on error
    siteName.value = DEFAULT_SITE_NAME
    siteTagline.value = DEFAULT_TAGLINE
  }
}

/**
 * Apply site branding to the document (title, favicon).
 */
function applyBranding() {
  // Title
  const title = siteTagline.value
    ? `${siteName.value} — ${siteTagline.value}`
    : siteName.value
  document.title = title

  // Meta description
  const metaDesc = document.querySelector('meta[name="description"]')
  if (metaDesc) {
    metaDesc.setAttribute('content', title)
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
    searchEnabled,
    registrationEnabled,
    userCustomizationEnabled,
    leaderboardVisibility,
    loaded,
    fetchSiteSettings,
    applyBranding,
  }
}
