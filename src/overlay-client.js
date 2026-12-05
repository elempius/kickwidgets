const settings=parseWidgetSettings(new URLSearchParams(location.search)),{channel,text,effect,background,animateBackground,speed}=settings;
document.documentElement.style.setProperty('--accent','#'+settings.color);if(settings.backgroundColor)document.documentElement.style.setProperty('--background-color','#'+settings.backgroundColor);
let values={'<subs_total>':'—','<subs_today>':'—','<subs_stream>':'—'};
function show(){renderWidget(text.replace(/<subs_(?:total|today|stream)>/g,t=>values[t]),effect,background,animateBackground,speed)}
const staleIndicator=document.querySelector('#stale-indicator');const live=createLiveValues((next,state,details)=>{values=next;staleIndicator.hidden=!details.stale.some(token=>text.includes(token));show()});show();live.set(channel,/<subs_(?:total|today|stream)>/.test(text));
