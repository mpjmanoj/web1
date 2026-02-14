const express = require('express');
const cors = require('cors');
const path = require('path');
const ExcelJS = require('exceljs');
const { v4: uuidv4 } = require('uuid');
const { runCrawl, getSession, deleteSession, stopCrawl } = require('./crawler');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json({ limit: '50mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// Store for SSE connections
const sseClients = new Map();

// --- API Routes ---

// Start a new crawl
app.post('/api/crawl', async (req, res) => {
    const { query } = req.body;

    if (!query || query.trim().length === 0) {
        return res.status(400).json({ error: 'Search query is required' });
    }

    const sessionId = uuidv4();
    console.log(`[${sessionId}] Starting crawl for: "${query}"`);

    // Start crawl in background
    runCrawl(query.trim(), sessionId).then(() => {
        console.log(`[${sessionId}] Crawl completed`);
    }).catch(err => {
        console.error(`[${sessionId}] Crawl failed:`, err);
    });

    res.json({ sessionId, message: 'Crawl started' });
});

// Get crawl status and results
app.get('/api/status/:sessionId', (req, res) => {
    const session = getSession(req.params.sessionId);

    if (!session) {
        return res.status(404).json({ error: 'Session not found' });
    }

    res.json({
        id: session.id,
        status: session.status,
        statusMessage: session.statusMessage,
        progress: session.progress,
        totalLinks: session.totalLinks,
        processedLinks: session.processedLinks,
        resultsCount: session.results.length,
        results: session.status === 'completed' || session.status === 'error' ? session.results : [],
    });
});

// SSE endpoint for real-time updates
app.get('/api/stream/:sessionId', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sessionId = req.params.sessionId;

    const interval = setInterval(() => {
        const session = getSession(sessionId);
        if (!session) {
            res.write(`data: ${JSON.stringify({ status: 'not_found' })}\n\n`);
            clearInterval(interval);
            res.end();
            return;
        }

        const data = {
            status: session.status,
            statusMessage: session.statusMessage,
            progress: session.progress,
            totalLinks: session.totalLinks,
            processedLinks: session.processedLinks,
            resultsCount: session.results.length,
        };

        res.write(`data: ${JSON.stringify(data)}\n\n`);

        if (session.status === 'completed' || session.status === 'error') {
            // Send final results
            res.write(`data: ${JSON.stringify({ ...data, results: session.results })}\n\n`);
            clearInterval(interval);
            res.end();
        }
    }, 500);

    req.on('close', () => {
        clearInterval(interval);
    });
});

// Export results to Excel
app.post('/api/export', async (req, res) => {
    const { data, query } = req.body;

    if (!data || !Array.isArray(data) || data.length === 0) {
        return res.status(400).json({ error: 'No data to export' });
    }

    try {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'Web Crawler GUI';
        workbook.created = new Date();

        // --- Main Results Sheet ---
        const mainSheet = workbook.addWorksheet('Search Results', {
            properties: { tabColor: { argb: '4F46E5' } }
        });

        // Header row with query info
        mainSheet.mergeCells('A1:F1');
        const titleCell = mainSheet.getCell('A1');
        titleCell.value = `Search Results: "${query || 'Unknown'}"`;
        titleCell.font = { bold: true, size: 16, color: { argb: 'FFFFFF' } };
        titleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '4F46E5' } };
        titleCell.alignment = { horizontal: 'center', vertical: 'middle' };
        mainSheet.getRow(1).height = 40;

        mainSheet.mergeCells('A2:F2');
        const dateCell = mainSheet.getCell('A2');
        dateCell.value = `Generated on: ${new Date().toLocaleString()} | Total Results: ${data.length}`;
        dateCell.font = { italic: true, size: 10, color: { argb: '666666' } };
        dateCell.alignment = { horizontal: 'center' };

        // Column headers
        const headerRow = mainSheet.addRow(['#', 'Title', 'URL', 'Description', 'Content Preview', 'Scraped At']);
        headerRow.font = { bold: true, color: { argb: 'FFFFFF' }, size: 11 };
        headerRow.height = 30;
        headerRow.eachCell((cell) => {
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '6366F1' } };
            cell.alignment = { horizontal: 'center', vertical: 'middle' };
            cell.border = {
                bottom: { style: 'medium', color: { argb: '4F46E5' } }
            };
        });

        // Set column widths
        mainSheet.getColumn(1).width = 5;
        mainSheet.getColumn(2).width = 40;
        mainSheet.getColumn(3).width = 50;
        mainSheet.getColumn(4).width = 60;
        mainSheet.getColumn(5).width = 60;
        mainSheet.getColumn(6).width = 22;

        // Data rows
        data.forEach((item, idx) => {
            const row = mainSheet.addRow([
                item.index || idx + 1,
                item.title || '',
                item.url || '',
                item.snippet || '',
                item.content || '',
                item.scrapedAt ? new Date(item.scrapedAt).toLocaleString() : '',
            ]);

            // Alternate row colors
            if (idx % 2 === 0) {
                row.eachCell((cell) => {
                    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F8F9FA' } };
                });
            }

            row.alignment = { wrapText: true, vertical: 'top' };
            row.height = 50;

            // Make URL clickable
            const urlCell = row.getCell(3);
            if (item.url) {
                urlCell.value = { text: item.url, hyperlink: item.url };
                urlCell.font = { color: { argb: '4F46E5' }, underline: true };
            }
        });

        // --- Tables/Lists Sheet (if any data has tables or lists) ---
        const hasStructuredData = data.some(d => (d.tables && d.tables.length > 0) || (d.lists && d.lists.length > 0));

        if (hasStructuredData) {
            const detailSheet = workbook.addWorksheet('Extracted Data', {
                properties: { tabColor: { argb: '10B981' } }
            });

            detailSheet.mergeCells('A1:D1');
            const detailTitle = detailSheet.getCell('A1');
            detailTitle.value = 'Extracted Tables & Lists';
            detailTitle.font = { bold: true, size: 14, color: { argb: 'FFFFFF' } };
            detailTitle.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '10B981' } };
            detailTitle.alignment = { horizontal: 'center', vertical: 'middle' };
            detailSheet.getRow(1).height = 35;

            let currentRow = 3;

            data.forEach((item) => {
                // Add tables
                if (item.tables && item.tables.length > 0) {
                    const sourceRow = detailSheet.addRow([`Source: ${item.title}`]);
                    sourceRow.font = { bold: true, size: 12, color: { argb: '4F46E5' } };
                    currentRow++;

                    item.tables.forEach((table, tIdx) => {
                        if (table.headers && table.headers.length > 0) {
                            const hRow = detailSheet.addRow(table.headers);
                            hRow.font = { bold: true, color: { argb: 'FFFFFF' } };
                            hRow.eachCell((cell) => {
                                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '6366F1' } };
                            });
                            currentRow++;
                        }

                        table.rows.forEach((row) => {
                            detailSheet.addRow(row);
                            currentRow++;
                        });

                        detailSheet.addRow([]);
                        currentRow++;
                    });
                }

                // Add lists
                if (item.lists && item.lists.length > 0) {
                    const sourceRow = detailSheet.addRow([`Lists from: ${item.title}`]);
                    sourceRow.font = { bold: true, size: 11, color: { argb: '10B981' } };
                    currentRow++;

                    item.lists.forEach((list) => {
                        list.forEach((listItem, lIdx) => {
                            detailSheet.addRow([`${lIdx + 1}. ${listItem}`]);
                            currentRow++;
                        });
                        detailSheet.addRow([]);
                        currentRow++;
                    });
                }
            });

            // Auto-fit columns
            detailSheet.columns.forEach(col => {
                col.width = 40;
            });
        }

        // Write to buffer
        const buffer = await workbook.xlsx.writeBuffer();

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="crawl_results_${Date.now()}.xlsx"`);
        res.send(Buffer.from(buffer));

    } catch (error) {
        console.error('Export error:', error);
        res.status(500).json({ error: 'Failed to generate Excel file' });
    }
});

// Stop crawl
app.post('/api/stop/:sessionId', (req, res) => {
    const stopped = stopCrawl(req.params.sessionId);
    if (stopped) {
        res.json({ message: 'Stop signal sent' });
    } else {
        res.status(404).json({ error: 'Session not found' });
    }
});

// Cleanup session
app.delete('/api/session/:sessionId', (req, res) => {
    deleteSession(req.params.sessionId);
    res.json({ message: 'Session cleaned up' });
});

// Serve frontend
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start server
app.listen(PORT, () => {
    console.log(`\n🚀 Web Crawler GUI is running!`);
    console.log(`📍 Open in your browser: http://localhost:${PORT}`);
    console.log(`\nReady to crawl the web!\n`);
});
