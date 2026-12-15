<script setup lang="ts">
import MediaGrid from '../../components/media/MediaGrid.vue'
import MediaItemPanel from '../../components/media/MediaItemPanel.vue'

definePageMeta({ layout: 'builder' })

const {
  selectedId,
  grid,
  aiAvailable,
  batching,
  batchError,
  batchItems,
  acceptingId,
  missingAltCount,
  onSelect,
  onBinned,
  onUpdated,
  batchSuggest,
  acceptBatch,
  editBatch,
  loadAi,
} = useMediaLibrary()

onMounted(loadAi)
</script>

<template>
  <div class="flex min-h-[calc(100dvh-var(--sb-top))] min-w-0 flex-col lg:flex-row">
    <div class="sb-page min-w-0 flex-1">
      <UiPageHeader title="Media" description="Photos, videos and files used on the site. Good alt text helps everyone.">
        <FwbButton
          v-if="aiAvailable && missingAltCount"
          color="light"
          size="sm"
          :disabled="batching"
          data-testid="batch-suggest-alt"
          @click="batchSuggest"
        >
          {{ batching ? 'Suggesting…' : `Suggest alt text for ${missingAltCount} ${missingAltCount === 1 ? 'image' : 'images'}` }}
        </FwbButton>
      </UiPageHeader>
      <p v-if="batchError" class="mb-4 text-sm text-gray-700 dark:text-gray-300">{{ batchError }}</p>
      <div v-if="batchItems.length" class="mb-4 rounded-lg border border-gray-200 dark:border-gray-700 p-3" data-testid="batch-alt-suggestions">
        <p class="mt-0 mb-2 text-sm font-medium text-gray-900 dark:text-gray-100">Suggested alt text — not saved until you use it</p>
        <ul class="m-0 list-none space-y-3 p-0">
          <li v-for="item in batchItems" :key="item.mediaId" class="min-w-0 rounded-md bg-gray-50 p-2 text-sm dark:bg-gray-900">
            <p class="m-0 font-medium break-words text-gray-800 dark:text-gray-200">{{ item.filename }}</p>
            <p v-if="item.suggestion" class="mb-2 mt-1 break-words text-gray-700 dark:text-gray-300">{{ item.suggestion }}</p>
            <p v-else class="mb-2 mt-1 text-gray-600 dark:text-gray-400">{{ item.message || 'No suggestion.' }}</p>
            <div v-if="item.suggestion" class="flex flex-wrap gap-2">
              <FwbButton size="sm" :disabled="acceptingId === item.mediaId" @click="acceptBatch(item)">Use this</FwbButton>
              <FwbButton size="sm" color="light" @click="editBatch(item)">Edit</FwbButton>
            </div>
          </li>
        </ul>
      </div>
      <MediaGrid ref="grid" :selected-id="selectedId" @choose="onSelect" @uploaded="onSelect" />
    </div>
    <div v-if="selectedId" class="min-w-0 w-full border-t border-gray-200 dark:border-gray-700 lg:w-80 lg:shrink-0 lg:border-t-0">
      <MediaItemPanel :item-id="selectedId" @updated="onUpdated" @binned="onBinned" />
    </div>
  </div>
</template>
