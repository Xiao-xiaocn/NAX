import { ref } from 'vue'

// Module-level state (shared across all components)
const editMode = ref(false)

export function useEditMode() {
  function toggleEditMode() {
    editMode.value = !editMode.value
  }

  function disableEditMode() {
    editMode.value = false
  }

  return { editMode, toggleEditMode, disableEditMode }
}
