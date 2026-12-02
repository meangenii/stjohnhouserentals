// Compare editable values with the same defaults used by the editor. Derived
// headers, source metadata, and publication state do not count as local edits.
export function linksDraftSnapshot(document) {
  if (!document) return ''
  return JSON.stringify({
    entries: (document.entries || []).map((entry) => ({
      id: entry.id, category: entry.category, title: entry.title || '',
      url: entry.url || '', section: entry.section || '', description: entry.description || '',
      imageUrl: entry.imageUrl || '', phones: entry.phones || [], email: entry.email || '',
      location: entry.location || '', published: entry.published === true,
    })),
    categories: (document.categories || []).map((category) => ({
      id: category.id, label: category.label, visible: category.visible,
      style: category.style, color: category.color || '', backgroundColor: category.backgroundColor || '',
      column: category.column, layout: category.layout, listingLayout: category.listingLayout || category.layout,
      sections: category.sections || [],
      card: { imageUrl: category.card?.imageUrl || '', imageKey: category.card?.imageKey || '', title: category.card?.title || '', subtitle: category.card?.subtitle || '' },
    })),
    settings: { excludedSharedIds: document.settings?.excludedSharedIds || [], order: document.settings?.order || [] },
  })
}
