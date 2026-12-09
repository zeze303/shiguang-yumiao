// 修改此文件后重新编译。真实角色始终取自 /login，不由页面切换。
module.exports = {
  useMock: false,
  mockRole: 'volunteer',
  baseURL: 'https://sgym.api.13701.top/api/app',
  timeout: 30000,
  mockDelay: 450,
  // 体验版专用令牌：留空时完全不影响线上行为；体验版源码里填入后端 EXPERIENCE_TOKEN 的值
  experienceToken: '',
  // 调试三态：normal / empty / error（仅在 mock 模式生效）
  mockState: 'normal'
};
