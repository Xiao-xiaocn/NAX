import { ref, watch } from 'vue'

const KEY_MOBILE = 'nax-grid-cols-mobile'
const KEY_DESKTOP = 'nax-grid-cols-desktop'

function load(key, fallback) {
  const raw = localStorage.getItem(key)
  const n = parseInt(raw)
  if (key === KEY_MOBILE) return (n >= 0 && n <= 2) ? n : fallback
  return (n >= 2 && n <= 6) ? n : fallback
}

// Mobile default: 2 cols, Desktop default: 0 = auto (responsive)
const gridColsMobile = ref(load(KEY_MOBILE, 2))
const gridColsDesktop = ref(load(KEY_DESKTOP, 0))

watch(gridColsMobile, (val) => localStorage.setItem(KEY_MOBILE, String(val)))
watch(gridColsDesktop, (val) => localStorage.setItem(KEY_DESKTOP, String(val)))

export function useGridColumns() {
  function setGridColsMobile(n) { gridColsMobile.value = n }
  function setGridColsDesktop(n) { gridColsDesktop.value = n }

  return { gridColsMobile, gridColsDesktop, setGridColsMobile, setGridColsDesktop }
}
