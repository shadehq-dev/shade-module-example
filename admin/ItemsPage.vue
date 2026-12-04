<script setup lang="ts">
/** The module's admin screen: its items, read from its session route. Compiled into the package. */
const { t } = useI18n()
useSeoMeta({ title: () => t('example.title') })
const { data } = await useFetch<{ id: string, name: string }[]>('/api/packages/example/items')
</script>

<template>
  <UDashboardPanel id="example">
    <template #header>
      <AdminTopBar :title="t('example.title')" />
    </template>
    <template #body>
      <ul class="flex flex-col gap-2 p-4" data-testid="example-items">
        <li v-for="item in data ?? []" :key="item.id">
          {{ item.name }}
        </li>
      </ul>
    </template>
  </UDashboardPanel>
</template>
