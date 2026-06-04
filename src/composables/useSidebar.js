import { ref } from 'vue'

// Module-level reactive state — shared across all consumers
const showLeftSidebar = ref(false)
const showRightSidebar = ref(false)

export function useSidebar() {
  function toggleLeft() {
    // Close right if open when toggling left
    showLeftSidebar.value = !showLeftSidebar.value
    if (showLeftSidebar.value) {
      showRightSidebar.value = false
    }
  }

  function toggleRight() {
    // Close left if open when toggling right
    showRightSidebar.value = !showRightSidebar.value
    if (showRightSidebar.value) {
      showLeftSidebar.value = false
    }
  }

  function openLeft() {
    showRightSidebar.value = false
    showLeftSidebar.value = true
  }

  function closeLeft() {
    showLeftSidebar.value = false
  }

  function openRight() {
    showLeftSidebar.value = false
    showRightSidebar.value = true
  }

  function closeRight() {
    showRightSidebar.value = false
  }

  function closeAll() {
    showLeftSidebar.value = false
    showRightSidebar.value = false
  }

  return {
    showLeftSidebar,
    showRightSidebar,
    toggleLeft,
    toggleRight,
    openLeft,
    closeLeft,
    openRight,
    closeRight,
    closeAll,
  }
}
