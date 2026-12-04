/** The module's permissions, each prefixed with its name. Editors may read, only admins may manage. */
export const ACTIONS = { 'example.read': [], 'example.manage': [] } as const

declare module '@shadestack/module-sdk/shared' {
  interface ActionRegistry {
    'example.read': true
    'example.manage': true
  }
}
