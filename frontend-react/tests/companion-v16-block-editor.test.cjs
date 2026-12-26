/* Native component render and fixed timing regression. Run with node from frontend-react. */
const assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os'),fs=require('node:fs');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{QueryClient,QueryClientProvider}=require('@tanstack/react-query');
const esbuild=require('esbuild'),{Module}=require('node:module');
const output=esbuild.buildSync({entryPoints:[path.join(__dirname,'../src/components/CompanionV16BlockEditor.jsx')],bundle:true,platform:'node',mainFields:['module','main'],format:'cjs',jsx:'automatic',external:['react','react-dom','@tanstack/react-query'],loader:{'.css':'empty'},write:false}).outputFiles[0].text;
const compiled=new Module(path.join(__dirname,'v16-test-compiled.cjs'),module);compiled.paths=module.paths;compiled._compile(output,path.join(__dirname,'v16-test-compiled.cjs'));
const {CompanionV16BlockEditor,fixedAllocate,resizeFixed}=compiled.exports;
const queryClient=new QueryClient();queryClient.setQueryData(['companion-plans'],{plans:[{plan_id:'test',title:'Test plan',my_role:'owner'}],mock_tests:[]});
const html=renderToStaticMarkup(React.createElement(QueryClientProvider,{client:queryClient},React.createElement(CompanionV16BlockEditor,{planId:'test',date:'2026-12-27',start:540,end:600})));
for(const text of ['New Study Block','Use template','Save as template','Title','Date','Time','Plan','Repeat','Colour','Timeline','Sections','Add section','Notes','Cancel','Save block'])assert(html.includes(text),text);
for(const color of ['green','blue','purple','amber','rose','yellow'])assert(html.includes('title="'+color+'"'),color);
assert.equal((html.match(/<footer>/g)||[]).length,1);assert(html.indexOf('<footer>')>html.indexOf('Add notes'));
const rows=[{start_minute:540,end_minute:600},{start_minute:600,end_minute:660}];
let a=fixedAllocate(rows,1,60,540,600,15);assert.deepEqual(a.map(r=>r.end_minute-r.start_minute),[15,45]);
a=fixedAllocate([...rows,{start_minute:660,end_minute:675}],2,15,540,660,15);assert.equal(a.at(-1).end_minute,660);assert.equal(a.at(-1).end_minute-a.at(-1).start_minute,15);
assert.equal(fixedAllocate(rows,1,60,540,555,15),null);const b=resizeFixed(rows,540,630);assert.equal(b[0].end_minute,b[1].start_minute);assert.equal(b.at(-1).end_minute,630);
console.log('PASS: actual React server render, approved main fields and swatches, footer, fixed duration and resizing');
