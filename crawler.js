const puppeteer = require('puppeteer');
const { v4: uuidv4 } = require('uuid');

// Store active crawl sessions
const crawlSessions = new Map();

/**
 * Run the crawler using Puppeteer and DuckDuckGo (more permissive than Google)
 */
async function runCrawl(query, sessionId) {
    const session = {
        id: sessionId,
        status: 'starting',
        statusMessage: 'Initializing browser...',
        results: [],
        progress: 0,
        totalLinks: 0,
        processedLinks: 0,
        startTime: Date.now(),
        shouldStop: false,
    };
    crawlSessions.set(sessionId, session);

    let browser = null;

    try {
        console.log(`[${sessionId}] Launching browser for: ${query}`);

        browser = await puppeteer.launch({
            headless: "new",
            args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
        });

        const page = await browser.newPage();
        await page.setViewport({ width: 1366, height: 768 });
        await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36');

        session.status = 'crawling';
        session.statusMessage = 'Searching DuckDuckGo...';

        // Navigate to DuckDuckGo (less likely to block than Google)
        await page.goto(`https://duckduckgo.com/?q=${encodeURIComponent(query)}&ia=web`, {
            waitUntil: 'networkidle2',
            timeout: 30000
        });

        const searchResults = [];
        const foundUrls = new Set();
        let scrollAttempts = 0;
        const maxScrolls = 10; // Load about 100 results

        while (scrollAttempts < maxScrolls) {
            if (session.shouldStop) break;

            // Extract results from current view
            const newResults = await page.evaluate(() => {
                const items = [];
                const containers = document.querySelectorAll('article, div.nrn-react-div, .result');

                containers.forEach(el => {
                    const titleEl = el.querySelector('h2 a') || el.querySelector('a.result__a');
                    if (!titleEl) return;

                    const title = titleEl.innerText.trim();
                    const url = titleEl.href;

                    if (!title || !url || url.includes('duckduckgo.com')) return;

                    // Snippet
                    let snippet = '';
                    const snippetEl = el.querySelector('.result__snippet') || el.querySelector('div[data-testid="result-snippet"]');
                    if (snippetEl) snippet = snippetEl.innerText.trim();

                    items.push({ title, url, snippet });
                });
                return items;
            });

            // Add unique results
            newResults.forEach(r => {
                if (!foundUrls.has(r.url)) {
                    searchResults.push(r);
                    foundUrls.add(r.url);
                }
            });

            console.log(`[${sessionId}] Scroll ${scrollAttempts + 1}: Total results found: ${searchResults.length}`);
            session.statusMessage = `Found ${searchResults.length} results...`;

            if (searchResults.length >= 100) break; // Limit to 100 for balance

            // Handle "More Results" button or Infinite Scroll
            const moreButton = await page.$('button#more-results, a.result--more__btn');
            if (moreButton) {
                await moreButton.click();
                await new Promise(r => setTimeout(r, 2000));
            } else {
                // Scroll down to trigger infinite scroll
                await page.evaluate(() => window.scrollBy(0, window.innerHeight));
                await new Promise(r => setTimeout(r, 1000));
            }

            scrollAttempts++;
        }

        await page.close();

        // SCRAPING PHASE
        session.totalLinks = searchResults.length;
        if (session.totalLinks === 0) {
            session.status = 'completed';
            session.statusMessage = 'No results found. Try a different query.';
            if (browser) await browser.close();
            return session;
        }

        session.statusMessage = `Found ${session.totalLinks} links. Scraping...`;

        for (let i = 0; i < searchResults.length; i++) {
            if (session.shouldStop) {
                session.status = 'stopped';
                break;
            }

            const result = searchResults[i];
            session.processedLinks++;
            session.progress = Math.round((session.processedLinks / session.totalLinks) * 100);
            session.statusMessage = `Scraping ${session.processedLinks}/${session.totalLinks}: ${result.title.substring(0, 30)}...`;

            try {
                const scrapePage = await browser.newPage();
                await scrapePage.setRequestInterception(true);
                scrapePage.on('request', (req) => {
                    if (['image', 'stylesheet', 'font', 'media'].includes(req.resourceType())) req.abort();
                    else req.continue();
                });

                await scrapePage.goto(result.url, { waitUntil: 'domcontentloaded', timeout: 15000 });

                const data = await scrapePage.evaluate(() => {
                    const title = document.title;
                    const metaDesc = document.querySelector('meta[name="description"]')?.content || '';
                    let content = '';
                    const main = document.querySelector('main, article, body');
                    if (main) {
                        const clone = main.cloneNode(true);
                        clone.querySelectorAll('script, style, nav, footer, header').forEach(el => el.remove());
                        content = clone.innerText.replace(/\s+/g, ' ').trim().substring(0, 500);
                    }
                    return { title, metaDesc, content };
                });

                session.results.push({
                    index: i + 1,
                    title: data.title || result.title,
                    url: result.url,
                    snippet: result.snippet || data.metaDesc,
                    content: data.content,
                    tables: [], // Simplified for speed
                    lists: [],
                    scrapedAt: new Date().toISOString()
                });

                await scrapePage.close();
            } catch (err) {
                console.error(`[${sessionId}] Failed: ${result.url}`);
                session.results.push({
                    index: i + 1,
                    title: result.title,
                    url: result.url,
                    snippet: result.snippet,
                    content: '[Failed to load page]',
                    tables: [],
                    lists: [],
                    scrapedAt: new Date().toISOString()
                });
            }
            await new Promise(r => setTimeout(r, 500));
        }

        if (session.status !== 'stopped') {
            session.status = 'completed';
            session.statusMessage = 'Crawl completed successfully!';
        }

    } catch (error) {
        console.error(`[${sessionId}] Critical: ${error.message}`);
        session.status = 'error';
        session.statusMessage = `Error: ${error.message}`;
    } finally {
        if (browser) await browser.close();
    }

    return session;
}

function getSession(sessionId) {
    return crawlSessions.get(sessionId);
}

function deleteSession(sessionId) {
    crawlSessions.delete(sessionId);
}

function stopCrawl(sessionId) {
    const session = crawlSessions.get(sessionId);
    if (session) {
        session.shouldStop = true;
        return true;
    }
    return false;
}

module.exports = { runCrawl, getSession, deleteSession, stopCrawl };
