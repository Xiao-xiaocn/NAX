import { createApp } from 'vue'
import App from './App.vue'
import router from './router'
import './style.css'

const app = createApp(App)
app.use(router)
app.mount('#app')

// Reveal body now that Vue has rendered (skeleton or data is in the DOM)
// This prevents the flash where body is visible but #app is still empty.
document.documentElement.classList.remove('initial-loading')
// Clear bridge background — theme CSS has loaded by now
document.documentElement.style.backgroundColor = ''
