import { describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import InroadsMvpImportPanel from '@/components/author/InroadsMvpImportPanel.vue'

vi.mock('@/stores/activityStore', () => ({
  useActivityStore: () => ({
    load: vi.fn(),
    refreshList: vi.fn(),
  }),
}))

vi.mock('@/services/inroadsMvpImport', () => ({
  listInroadsMvpSlotFiles: vi.fn(async () => []),
  occupancyHasContent: vi.fn(),
  inspectInroadsMvpOccupancy: vi.fn(),
  importInroadsMvpPackage: vi.fn(),
  replaceInroadsMvpSlotFile: vi.fn(),
  replaceInroadsMvpWorkbook: vi.fn(),
}))

describe('InroadsMvpImportPanel downloads', () => {
  it('keeps every template download when import is locked', async () => {
    const wrapper = mount(InroadsMvpImportPanel, {
      props: { parentId: 'lesson-1', importsEnabled: false },
    })

    expect(wrapper.text()).not.toContain('Choose file')
    expect(wrapper.text()).not.toContain('Replace file')
    await wrapper.get('button[aria-haspopup="menu"]').trigger('click')

    const items = wrapper.findAll('[role="menuitem"]').map((item) => item.text())
    expect(items).toEqual([
      'Download XLS',
      'Download empty folders',
      'Download full packageAll files and the XLS file',
      'Download triggersHazard tap zones as JSON',
    ])
  })
})
