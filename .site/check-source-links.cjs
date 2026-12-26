// Run after Eleventy has built .site/_output. See issue #176.
const fs = require('node:fs')
const path = require('node:path')
const markdownIt = require('markdown-it')()
const assert = require('node:assert/strict')

const root = path.resolve(__dirname, '..')
const output = path.join(root, '.site/_output')
const chapters = ['docs/advanced-data-layouts', 'docs/data-model', 'docs/intro', 'docs/schemas']
const origin = 'https://ipld.example.invalid'

function walk(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
    const filename = path.posix.join(dir, entry.name)
    return entry.isDirectory() ? walk(filename) : filename.endsWith('.md') ? [filename] : []
  })
}
function isFile(filename) {
  try { return fs.statSync(filename).isFile() } catch { return false }
}
function route(filename) {
  return '/' + (path.posix.basename(filename) === 'index.md'
    ? path.posix.dirname(filename) : filename.slice(0, -3)) + '/'
}
function canonical(href, base) {
  const url = new URL(href, origin + base)
  return url.origin === origin && !url.search
    ? url.pathname.replace(/\/$/, '') + url.hash : null
}
function markdownHref(source, target) {
  const relative = path.posix.relative(path.posix.dirname(source), target)
  return relative.startsWith('../') ? relative : './' + relative
}
// The existing Eleventy transform handles ordinary .md pages in these cases.
// Directory index pages and unsupported relative cases are deliberately out of scope.
function renderedHref(source, relative) {
  const link = relative.slice(0, -3)
  return path.posix.basename(source) !== 'index.md' && link.startsWith('./')
    ? '../' + link.slice(2) : link
}

const failures = []
let checked = 0
for (const source of chapters.flatMap(walk)) {
  const pageRoute = route(source)
  const rendered = path.join(output, pageRoute, 'index.html')
  if (!isFile(rendered)) continue
  const sourceLinks = markdownIt.parse(fs.readFileSync(path.join(root, source), 'utf8'), {})
    .flatMap(token => token.children || []).filter(token => token.type === 'link_open')
    .map(token => token.attrGet('href'))
  const html = fs.readFileSync(rendered, 'utf8')
  // Eleventy renders Markdown links with double-quoted href attributes.
  const htmlLinks = new Set([...html.matchAll(/<a\b[^>]*?\bhref="([^"]*)"/g)]
    .map(match => canonical(match[1].replace(/&amp;/g, '&'), pageRoute)))
  for (const href of sourceLinks) {
    if (!href || href.startsWith('#') || href.startsWith('//')) continue
    const url = new URL(href, origin + pageRoute)
    if (url.origin !== origin || url.search) continue
    const filePart = href.split('#')[0]
    const target = filePart.endsWith('.md')
      ? path.posix.normalize(filePart.startsWith('/') ? filePart.slice(1) : path.posix.join(path.posix.dirname(source), filePart))
      : url.pathname.replace(/^\/|\/$/g, '') + '.md'
    if (!target.startsWith('docs/') || path.posix.basename(target) === 'index.md' ||
        !isFile(path.join(root, target))) continue
    const relative = markdownHref(source, target)
    const destination = route(target).replace(/\/$/, '') + url.hash
    if (canonical(renderedHref(source, relative) + url.hash, pageRoute) !== destination) continue
    // Already valid source references do not need mechanical rewriting.
    const originalSource = path.join(root, filePart.startsWith('/') ? filePart.slice(1) : path.posix.join(path.posix.dirname(source), filePart))
    if (!filePart.endsWith('.md') && fs.existsSync(originalSource)) continue
    checked++
    if (!filePart.endsWith('.md') || !isFile(originalSource)) {
      failures.push(source + ': ' + href + ' should resolve to ' + relative + url.hash)
      continue
    }
    if (!htmlLinks.has(destination) || !isFile(path.join(output, route(target), 'index.html'))) {
      failures.push(source + ': rendered link does not reach ' + destination)
    }
  }
}
assert(checked > 0, 'No documentation links checked. Run npm run build first.')
assert.equal(failures.length, 0, failures.join('\n'))
console.log('Verified ' + checked + ' Markdown source and rendered documentation links.')
