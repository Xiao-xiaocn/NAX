const fs = require('fs');
let content = fs.readFileSync('src/components/NavGrid.vue', 'utf-8');

// Replace the first check to add a console.log
const oldCheck = 'if (!categoryContainerRef.value) return';
const newCheck = "console.log('[Drag] init, editMode:', editMode.value, 'canCustomize:', canUserCustomize.value); if (!categoryContainerRef.value) return";

content = content.replace(oldCheck, newCheck);

// Also add log after Sortable creation
content = content.replace(
  'categorySortableInstance = initSortable(categoryContainerRef.value, {',
  "console.log('[Drag] creating Sortable...'); categorySortableInstance = initSortable(categoryContainerRef.value, {"
);

// Add log after Sortable created
content = content.replace(
  '  })',
  "  }); console.log('[Drag] Sortable created:', !!categorySortableInstance);"
);

fs.writeFileSync('src/components/NavGrid.vue', content);
console.log('Done');
