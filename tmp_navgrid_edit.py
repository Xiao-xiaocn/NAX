import re

with open('src/components/NavGrid.vue', 'r', encoding='utf-8') as f:
    lines = f.readlines()

# Find the function boundaries
start = None
end = None
for i, line in enumerate(lines):
    if 'function initCategoryDrag()' in line:
        start = i
    if start is not None and line.strip() == '}' and i > start + 5:
        # Found closing brace of initCategoryDrag (after several lines)
        if i > start + 20:  # Make sure we're past the function body
            end = i
            break

print(f"initCategoryDrag: lines {start+1}-{end+1}")

# New function body
new_func = """function initCategoryDrag() {
  // Check conditions first; only destroy after confirming we should init
  if (!categoryContainerRef.value) return
  if (!editMode.value || !canUserCustomize.value || !currentUserId) {
    destroyCategoryDrag()
    return
  }

  const draggableIds = getDraggableCategoryIds()
  if (draggableIds.length < 2) {
    destroyCategoryDrag()
    return
  }

  // Conditions met: destroy old instance and create new one
  destroyCategoryDrag()

  // Super admin can drag system defaults too; regular users cannot
  const filterSelector = isSuperAdmin.value ? '' : '[data-cat-system="true"]'

  categorySortableInstance = initSortable(categoryContainerRef.value, {
    handle: '.cat-drag-handle',
    draggable: '[data-cat-id]',
    filter: filterSelector || undefined,
    onEnd: async () => {
      const items = categoryContainerRef.value.querySelectorAll('[data-cat-id]')
      const orderedIds = Array.from(items).map(el => el.dataset.catId)
      // Keep only draggable IDs in the new order
      const targetIds = orderedIds.filter(id => draggableIds.includes(id))
      if (targetIds.length < 2) return
      try {
        if (isSuperAdmin.value) {
          await reorderCategories(targetIds)
        } else {
          await reorderMyCategories(targetIds)
        }
      } catch (err) {
        console.error('[NavGrid] category reorder failed:', err)
      }
    },
  })
}
"""

lines[start:end+1] = [new_func]

with open('src/components/NavGrid.vue', 'w', encoding='utf-8') as f:
    f.writelines(lines)

print("Done")
