<script setup lang="ts">
import type { PluginCatalogChrome } from '#shared/blocks/fields'
import { emptyRichText, richTextToPlain, type RichTextDoc } from '#shared/richtext'
import RichTextField from '../editor/RichTextField.vue'
import { SOCIAL_NETWORKS, type FooterDoc } from '#shared/site-parts'
import { type SitePartListItem } from '../../utils/site-parts'
import ChromeTemplateField from './ChromeTemplateField.vue'
import SocialRow from './SocialRow.vue'
import { cloneDraft } from '#shared/clone'

const props = defineProps<{
  modelValue: FooterDoc
  menus: SitePartListItem[]
  chromePlugins?: PluginCatalogChrome[]
  canDesign?: boolean
}>()
const emit = defineEmits<{ 'update:modelValue': [FooterDoc] }>()

const NONE = '__none__'
const menuOptions = computed(() => [
  { name: 'None', value: NONE },
  ...props.menus.filter((m) => m.kind === 'menu').map((m) => ({ name: m.label, value: m.key })),
])

const unusedNetworks = computed(() => SOCIAL_NETWORKS.filter((n) => !props.modelValue.social.some((s) => s.network === n)))

function patch(update: Partial<FooterDoc>) {
  emit('update:modelValue', { ...props.modelValue, ...update })
}

function setText(doc: RichTextDoc) {
  patch({ text: richTextToPlain(doc).trim() ? doc : null })
}

function setContact(field: 'email' | 'phone' | 'address', value: string) {
  const next = value.trim() ? value : null
  patch({ contact: { ...props.modelValue.contact, [field]: next } })
}

function setLegal(key: string) {
  patch({ legalMenuKey: !key || key === NONE ? null : key })
}

function addSocial() {
  const network = unusedNetworks.value[0]
  if (!network) return
  patch({ social: [...props.modelValue.social, { network, url: 'https://' }] })
}

function setSocial(index: number, update: { network?: (typeof SOCIAL_NETWORKS)[number]; url?: string }) {
  const social = cloneDraft(props.modelValue.social)
  const row = social[index]
  if (!row) return
  if (update.network) row.network = update.network
  if (update.url !== undefined) row.url = update.url
  patch({ social })
}

function removeSocial(index: number) {
  patch({ social: props.modelValue.social.filter((_, i) => i !== index) })
}

const menuParts = computed(() => props.menus.filter((m) => m.kind === 'menu'))
const extraRows = computed(() => props.modelValue.extraMenus ?? [])

function addExtra() {
  if (extraRows.value.length >= 4) return
  const key = menuParts.value[0]?.key
  if (!key) return
  patch({ extraMenus: [...extraRows.value, { key }] })
}

function setExtra(index: number, update: { key?: string; title?: string }) {
  const rows = cloneDraft(extraRows.value)
  const row = rows[index]
  if (!row) return
  if (update.key) row.key = update.key
  if (update.title !== undefined) {
    const title = update.title.trim()
    if (title) row.title = title
    else delete row.title
  }
  patch({ extraMenus: rows })
}

function removeExtra(index: number) {
  const rows = extraRows.value.filter((_, i) => i !== index)
  if (rows.length) {
    patch({ extraMenus: rows })
    return
  }
  const { extraMenus: _gone, ...rest } = props.modelValue
  emit('update:modelValue', rest)
}
</script>

<template>
  <div class="space-y-4">
    <ChromeTemplateField
      kind="footer"
      :class="canDesign === false ? 'pointer-events-none opacity-70' : ''"
      :plugin-id="modelValue.pluginId"
      :chrome-plugins="chromePlugins"
      @update:plugin-id="patch({ pluginId: $event })"
    />
    <UiSection v-if="canDesign !== false" title="Layout and colour" icon="footer">
      <div class="grid grid-cols-1 gap-2">
        <label v-for="o in [{ v: 'columns', t: 'Columns', d: 'Logo and tagline, a contact column, and links with social icons.' }, { v: 'simple', t: 'Simple', d: 'Everything stacked in one column.' }]" :key="o.v" class="flex cursor-pointer gap-3 rounded-lg border border-gray-200 p-3 text-sm has-[:checked]:border-blue-600 has-[:checked]:bg-blue-50/60 dark:border-gray-700 dark:has-[:checked]:bg-blue-500/10">
          <input type="radio" class="mt-0.5 text-blue-600" name="footer-layout" :checked="(modelValue.layout ?? 'simple') === o.v" @change="patch({ layout: o.v as FooterDoc['layout'] })" />
          <span><span class="block font-medium text-gray-900 dark:text-white">{{ o.t }}</span><span class="text-gray-600 dark:text-gray-400">{{ o.d }}</span></span>
        </label>
      </div>
      <div class="flex items-center justify-between gap-3">
        <span class="text-sm font-medium text-gray-900 dark:text-white">Background</span>
        <UiSegmented
          :model-value="modelValue.appearance ?? 'light'"
          :options="[{ value: 'light', label: 'Light', icon: 'sun' }, { value: 'dark', label: 'Dark', icon: 'moon' }]"
          label="Footer background"
          @update:model-value="patch({ appearance: $event === 'dark' ? 'dark' : 'light' })"
        />
      </div>
      <p class="m-0 text-xs text-gray-500 dark:text-gray-400">A dark footer uses the dark-background logo from Brand and Design.</p>
    </UiSection>

    <UiSection v-if="modelValue.layout === 'columns'" title="Columns" description="The tagline, column headings and the links menu.">
      <FwbInput :model-value="modelValue.tagline?.lead ?? ''" label="Tagline" @update:model-value="patch({ tagline: String($event).trim() ? { lead: String($event), accent: modelValue.tagline?.accent ?? '' } : null })" />
      <FwbInput :model-value="modelValue.tagline?.accent ?? ''" label="Tagline, highlighted second line" :disabled="!modelValue.tagline" @update:model-value="patch({ tagline: modelValue.tagline ? { ...modelValue.tagline, accent: String($event) } : null })" />
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FwbInput :model-value="modelValue.contactTitle ?? ''" label="Contact heading" @update:model-value="patch({ contactTitle: String($event).trim() || null })" />
        <FwbInput :model-value="modelValue.linksTitle ?? ''" label="Links heading" @update:model-value="patch({ linksTitle: String($event).trim() || null })" />
      </div>
      <FwbSelect v-if="canDesign !== false" :model-value="modelValue.linksMenuKey ?? NONE" :options="menuOptions" label="Links menu" @update:model-value="patch({ linksMenuKey: !String($event) || String($event) === NONE ? null : String($event) })" />
      <FwbInput :model-value="modelValue.legalText ?? ''" label="Small print (bottom right)" @update:model-value="patch({ legalText: String($event).trim() || null })" />
    </UiSection>

    <UiSection v-if="canDesign !== false" title="Extra link columns" description="Up to four more menus, each with an optional column title." icon="list">
      <div v-for="(row, index) in extraRows" :key="`${row.key}-${index}`" class="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
        <div class="flex items-center justify-between gap-2">
          <p class="m-0 text-sm font-medium text-gray-900 dark:text-white">Column {{ index + 1 }}</p>
          <button type="button" class="grid size-7 place-items-center rounded-md text-gray-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10" :aria-label="`Remove column ${index + 1}`" @click="removeExtra(index)">
            <UiIcon name="trash" :size="15" />
          </button>
        </div>
        <FwbSelect :model-value="row.key" :options="menuParts.map((m) => ({ name: m.label, value: m.key }))" :label="`Menu for column ${index + 1}`" @update:model-value="setExtra(index, { key: String($event) })" />
        <FwbInput :model-value="row.title ?? ''" :label="`Column ${index + 1} title (optional)`" @update:model-value="setExtra(index, { title: String($event) })" />
      </div>
      <FwbButton size="sm" color="light" :disabled="extraRows.length >= 4 || !menuParts.length" @click="addExtra">
        <span class="inline-flex items-center gap-1.5"><UiIcon name="plus" :size="14" /> Add a column</span>
      </FwbButton>
      <p v-if="!menuParts.length" class="m-0 text-xs text-gray-500 dark:text-gray-400">Add a menu before you can use it as a column.</p>
      <p v-else-if="extraRows.length >= 4" class="m-0 text-xs text-gray-500 dark:text-gray-400">Four columns is the limit.</p>
    </UiSection>

    <UiSection title="About and contact">
      <div>
        <RichTextField :model-value="modelValue.text ?? emptyRichText()" label="About this organisation" :rows="3" @update:model-value="setText" />
      </div>
      <FwbInput :model-value="modelValue.contact.email ?? ''" label="Email" type="email" @update:model-value="setContact('email', String($event))" />
      <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <FwbInput :model-value="modelValue.contact.phone ?? ''" label="Phone" @update:model-value="setContact('phone', String($event))" />
        <FwbInput :model-value="modelValue.charityNumber ?? ''" label="Charity number" @update:model-value="patch({ charityNumber: String($event).trim() || null })" />
      </div>
      <FwbInput :model-value="modelValue.contact.address ?? ''" label="Address" @update:model-value="setContact('address', String($event))" />
      <FwbSelect v-if="canDesign !== false" :model-value="modelValue.legalMenuKey ?? NONE" :options="menuOptions" label="Legal menu (privacy, terms)" @update:model-value="setLegal(String($event))" />
    </UiSection>

    <UiSection title="Social links" :description="`${modelValue.social.length} of ${SOCIAL_NETWORKS.length}`">
      <SocialRow
        v-for="(row, index) in modelValue.social"
        :key="`${row.network}-${index}`"
        :row="row"
        :unused="unusedNetworks"
        @change="setSocial(index, $event)"
        @remove="removeSocial(index)"
      />
      <FwbButton size="sm" color="light" :disabled="!unusedNetworks.length" @click="addSocial">
        <span class="inline-flex items-center gap-1.5"><UiIcon name="plus" :size="14" /> Add social link</span>
      </FwbButton>
    </UiSection>
  </div>
</template>
