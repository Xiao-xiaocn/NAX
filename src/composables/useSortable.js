import { onUnmounted } from 'vue'
import Sortable from 'sortablejs'

/**
 * Vue 3 composable wrapping SortableJS.
 *
 * Usage:
 *   const { initSortable } = useSortable()
 *   onMounted(() => initSortable(containerEl, { onEnd: handleDrop }))
 *
 * Sortable instances are auto-destroyed on component unmount.
 */
export function useSortable() {
  const instances = []

  /**
   * Initialize Sortable on an element.
   * @param {HTMLElement} el - the container element
   * @param {object} options - SortableJS options (see sortablejs docs)
   * @returns {Sortable} the Sortable instance
   */
  function initSortable(el, options = {}) {
    const instance = Sortable.create(el, {
      animation: 150,
      easing: 'cubic-bezier(0.4, 0, 0.2, 1)',
      ghostClass: 'sortable-ghost',
      chosenClass: 'sortable-chosen',
      dragClass: 'sortable-drag',
      ...options,
    })
    instances.push(instance)
    return instance
  }

  onUnmounted(() => {
    for (const instance of instances) {
      instance.destroy()
    }
    instances.length = 0
  })

  return { initSortable }
}
