import DefaultTheme from 'vitepress/theme';
import './custom.css';
import ParticleHome from './ParticleHome.vue';

export default {
  extends: DefaultTheme,
  enhanceApp({ app }) {
    app.component('ParticleHome', ParticleHome);
  },
};
