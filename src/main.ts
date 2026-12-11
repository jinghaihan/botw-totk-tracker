import type { UserModule } from './types'
import { createApp } from 'vue'
import App from './app.vue'
import { createZeldaNotesConnection } from './games/zelda-notes-connection'
import '@unocss/reset/tailwind.css'
import 'uno.css'
import '@/assets/main.css'

// Transport only: no UI, profile writes, or automatic progress import.
window.zeldaNotes = createZeldaNotesConnection()

function bootstrap() {
  const app = createApp(App)

  Object.values(import.meta.glob<{ install: UserModule }>('./modules/*.ts', { eager: true }))
    .forEach(i => i.install?.({ app }))

  app.mount('#app')
}
bootstrap()
