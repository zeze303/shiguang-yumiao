Component({
  properties: { sources: { type: Array, value: [] } },
  data: { entries: [], expanded: false },
  observers: {
    sources(sources) {
      this.setData({ entries: (Array.isArray(sources) ? sources : []).slice(0, 5), expanded: false });
    }
  },
  methods: {
    toggle() { this.setData({ expanded: !this.data.expanded }); }
  }
});
