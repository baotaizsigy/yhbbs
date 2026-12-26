// 静态页面（关于 / 404）只需要顶栏
import { boot } from './core.js';

boot(document.body.dataset.page === 'about' ? '' : '', null);
