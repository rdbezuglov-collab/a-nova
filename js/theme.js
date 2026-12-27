// a'Nova Lab: переключение стиля оформления и палитры (две палитры на стиль).
// Стили: glass (Жидкое стекло), bento (Редакционный минимализм), neumorph
// (Неоморфизм). Палитры: glass — cosmos/arctic, bento — mono/journal,
// neumorph — beige/graphite. Первая палитра в списке — стартовая для стиля.
(() => {
  'use strict';
  const styles = {glass:'Жидкое стекло', bento:'Редакционный минимализм', neumorph:'Неоморфизм'};
  const palettes = {glass:['cosmos','arctic'], bento:['mono','journal'], neumorph:['beige','graphite']};
  const paletteNames = {graphite:'Чистый карбон', beige:'Холодный титан', mono:'Швейцарский ч/б', journal:'Светлый монохром', cosmos:'Ч/Б обсидиан', arctic:'Матовый кварц'};
  const colors = {graphite:'#1A1A1A',beige:'#E4E7EC',journal:'#F4F5F7',mono:'#FFFFFF',arctic:'#E6E9EF',cosmos:'#080808'};
  const root=document.documentElement, lab=document.getElementById('lab');
  if (!lab) return;
  const sb=[...lab.querySelectorAll('[data-style-option]')], pb=[...lab.querySelectorAll('[data-palette-option]')];
  const status=document.getElementById('lab-status'), meta=document.querySelector('meta[name="theme-color"]');
  const name=document.getElementById('lab-palette-name');
  let style=root.dataset.style, palette=root.dataset.palette;
  if (!Object.hasOwn(palettes,style)) style='glass';
  if (!palettes[style].includes(palette)) palette=palettes[style][0];
  function save() { try { localStorage.setItem('anova:style',style); localStorage.setItem('anova:palette',palette); } catch(e) {} }
  function render() {
    root.dataset.style=style; root.dataset.palette=palette;
    sb.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.styleOption===style)));
    pb.forEach(b=>{const k=b.dataset.paletteOption; b.hidden=b.dataset.forStyle!==style; b.setAttribute('aria-pressed',String(!b.hidden && k===palette));});
    if(meta) meta.content=colors[palette];
    const num='0'+(palettes[style].indexOf(palette)+1), title='«'+paletteNames[palette]+'»';
    if(name) name.textContent=num+' '+title;
    if(status) status.textContent='Стиль: '+styles[style]+'. Палитра: '+num+' '+title+'.';
  }
  render();
  lab.addEventListener('click',e=>{
    const b=e.target.closest('button'); if(!b || !lab.contains(b)) return;
    if(b.id==='lab-reset') {
      style='glass'; palette='cosmos'; render();
      try {localStorage.removeItem('anova:style');localStorage.removeItem('anova:palette');} catch(e) {} return;
    }
    if(b.dataset.styleOption && Object.hasOwn(palettes,b.dataset.styleOption)) {
      const next=b.dataset.styleOption;
      if(next!==style) {style=next; palette=palettes[style][0]; render(); save();} return;
    }
    if(b.dataset.paletteOption && palettes[style].includes(b.dataset.paletteOption)) {palette=b.dataset.paletteOption; render(); save();}
  });
})();
