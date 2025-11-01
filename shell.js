(function(){
  const iframe = document.getElementById('stage');
  const loading = document.getElementById('loading');
  const routes = {
    page1: 'page1/index.html',
    page2: 'page2/index.html',
    page3: 'page3/index.html',
  };

  function setSrc(path, search) {
    const q = search || '';
    const url = path + (q || '');
    iframe.src = url;
  }

  function fadeTo(path, search) {
    try { iframe.classList.add('fade'); } catch(_) {}
    if (loading) loading.style.display = 'block';
    // 等一帧确保过渡
    setTimeout(() => setSrc(path, search), 50);
  }

  function onFrameLoad() {
    try { iframe.classList.remove('fade'); } catch(_) {}
    if (loading) loading.style.display = 'none';
  }
  iframe.addEventListener('load', onFrameLoad);

  // 接收来自子页面的导航消息
  window.addEventListener('message', function(ev){
    const data = ev && ev.data;
    if (!data || typeof data !== 'object') return;
    if (data.type === 'arrebol:navigate') {
      const to = data.to;
      let search = data.search || '';
      // 允许强制追加 fireworks 参数（也可由子页拼好传入）
      if (data.fireworks === 1 || data.fireworks === true) {
        try {
          const sp = new URLSearchParams(search || window.location.search || '');
          sp.set('fireworks', '1');
          search = '?' + sp.toString();
        } catch(_) {}
      }
      if (to === 'page2') fadeTo(routes.page2, search);
      else if (to === 'page3') fadeTo(routes.page3, search);
      else if (to === 'page1') fadeTo(routes.page1, search);
    }
  });

  // 初次进入：从顶层 URL 继承查询串
  const initialSearch = window.location.search || '';
  setSrc(routes.page1, initialSearch);
})();
