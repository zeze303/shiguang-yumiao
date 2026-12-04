const api = require('../../utils/api'),
  ui = require('../../utils/page');
const POLL_MS = 3000, POLL_MAX = 8;
function isPlaceholder(url) {
  return !url || !/^https:\/\//.test(String(url));
}
Page({
  data: { status: 'loading', poem: null, coverPending: false },
  onLoad(q) {
    this.query = q;
    this.load();
  },
  onUnload() {
    this.stopCoverPoll();
  },
  stopCoverPoll() {
    if (this.coverTimer) {
      clearTimeout(this.coverTimer);
      this.coverTimer = null;
    }
  },
  startCoverPoll() {
    this.stopCoverPoll();
    this.pollCount = 0;
    const tick = async () => {
      if (this.pollCount++ >= POLL_MAX) {
        this.setData({ coverPending: false });
        return;
      }
      try {
        const items = await api.poems(this.query.studentId);
        const poem = items.find((p) => String(p.id) === this.query.id);
        if (poem && !isPlaceholder(poem.cover_url || poem.coverUrl)) {
          this.setData({ poem, coverPending: false });
          this.stopCoverPoll();
          return;
        }
      } catch (_) {}
      this.coverTimer = setTimeout(tick, POLL_MS);
    };
    this.setData({ coverPending: true });
    this.coverTimer = setTimeout(tick, POLL_MS);
  },
  async load() {
    if (!(await ui.guard(this))) return;
    try {
      const items = await api.poems(this.query.studentId);
      const poem = items.find((p) => String(p.id) === this.query.id);
      const ready = poem && poem.content;
      this.setData({ poem, status: ready ? 'ready' : 'empty', error: '' });
      if (ready && isPlaceholder(poem.cover_url || poem.coverUrl)) this.startCoverPoll();
    } catch (e) {
      if (ui.authError(this, e)) return;
      this.setData({ status: 'error', error: ui.errorMessage(e) });
    }
  },
  coverError() {
    this.setData({ 'poem.cover_url': '' });
  },
  generate() {
    ui.navigate('poem-generate', { id: this.data.poem.student_id });
  },
  share() {
    ui.navigate('poem-share', { id: this.data.poem.id, studentId: this.data.poem.student_id });
  },
  back() {
    wx.navigateBack();
  }
});
