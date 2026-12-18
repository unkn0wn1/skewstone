// The published search script. tokenize, searchSnippet and rankSearch are the functions in
// shared/search-index.ts. Embedding their source means the browser runs that code, not a second copy.
import { rankSearch, searchScore, searchSnippet, tokenize } from '../../shared/search-index'

function source(fn: { toString(): string }): string {
  return fn.toString().replace(/__name\([^)]*\);/g, '')
}

const BOOT = `(function(){
var loaded=null;
function norm(path){if(!path||path==="/")return"/";return path.replace(/\\/+$/,"")}
function clear(list){while(list.firstChild)list.removeChild(list.firstChild)}
function paint(root,query,data,focus){
var status=root.querySelector("[data-search-status]");
var list=root.querySelector("[data-search-list]");
var heading=root.querySelector("[data-search-heading]");
if(!status||!list)return;
var hits=rankSearch(data,query);
clear(list);
if(!hits.length)status.textContent="No results for "+query;
else{
status.textContent=hits.length===1?"1 result":hits.length+" results";
for(var i=0;i<hits.length;i++){
var hit=hits[i];
var li=document.createElement("li");
var a=document.createElement("a");
a.href=hit.path;
a.textContent=hit.title;
li.appendChild(a);
if(hit.snippet){var p=document.createElement("p");p.textContent=hit.snippet;li.appendChild(p)}
list.appendChild(li);
}
}
if(focus&&heading)heading.focus();
}
function run(query,focus){
var root=document.querySelector("[data-search-root]");
if(!root)return;
var status=root.querySelector("[data-search-status]");
var list=root.querySelector("[data-search-list]");
if(!status||!list)return;
var trimmed=query.trim();
if(!trimmed){clear(list);status.textContent="Type a word to search.";return}
function go(data){paint(root,trimmed,data,focus)}
if(loaded){go(loaded);return}
fetch("/search/index.json").then(function(res){return res.json()}).then(function(data){loaded=data;go(data)}).catch(function(){status.textContent="Search is not available right now."});
}
var forms=document.querySelectorAll("form.site-search");
for(var i=0;i<forms.length;i++){
forms[i].addEventListener("submit",function(event){
var action=this.getAttribute("action")||"";
if(norm(action)!==norm(location.pathname))return;
event.preventDefault();
var input=this.querySelector('input[name="q"]');
var value=input?input.value:"";
var url=new URL(location.href);
if(value.trim())url.searchParams.set("q",value.trim());
else url.searchParams.delete("q");
history.pushState(null,"",url.pathname+url.search);
run(value,true);
});
}
var initial=new URLSearchParams(location.search).get("q")||"";
if(initial.trim())run(initial,true);
})();
`

export const SEARCH_JS = `${source(tokenize)}\n${source(searchSnippet)}\n${source(searchScore)}\n${source(rankSearch)}\n${BOOT}`
