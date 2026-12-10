import json, subprocess

# Read-only: fetch the LIVE ain-shop worker bundle, report v48 markers.
code = (
    "async () => {"
    " const accountId = '1c2af07314007bab930917de72a287f4';"
    " const raw = await cloudflare.request({ method: 'GET',"
    "   path: '/accounts/' + accountId + '/workers/scripts/ain-shop' });"
    " const text = typeof raw === 'string' ? raw : JSON.stringify(raw);"
    " const boundary = text.split('\\r\\n')[0].trim();"
    " const parts = text.split(boundary);"
    " let bundle = null;"
    " for (const part of parts) {"
    "   if (part.indexOf('name=\"_worker.js\"') !== -1) {"
    "     const idx = part.indexOf('\\r\\n\\r\\n');"
    "     bundle = part.slice(idx + 4);"
    "     if (bundle.endsWith('\\r\\n')) bundle = bundle.slice(0, -2);"
    "     break;"
    "   }"
    " }"
    " if (!bundle) return { error: 'bundle parse failed', head: text.slice(0, 300) };"
    " const versions = await cloudflare.request({ method: 'GET',"
    "   path: '/accounts/' + accountId + '/workers/scripts/ain-shop/versions' });"
    " let vlist = null;"
    " try {"
    "   const arr = (versions && versions.result && Array.isArray(versions.result)) ? versions.result : (Array.isArray(versions) ? versions : null);"
    "   vlist = arr ? arr.slice(0, 3).map(v => ({ id: v.id, number: v.number, created_on: v.created_on })) : String(JSON.stringify(versions)).slice(0, 300);"
    " } catch (e) { vlist = 'versions check failed: ' + String(e && e.message || e); }"
    " return { bundleLen: bundle.length,"
    "   hasFilterWithCore: bundle.includes('filterWithCore'),"
    "   hasTitleHeadNoun: bundle.includes('titleHeadNoun'),"
    "   hasHeadConfirmed: bundle.includes('head-confirmed'),"
    "   hasSplitLuxury: bundle.includes('BAIN_DB_LUXURY'),"
    "   hasSplitHome: bundle.includes('BAIN_DB_HOME'),"
    "   hasSplitShoes: bundle.includes('BAIN_DB_SHOES'),"
    "   hasSplitBeauty: bundle.includes('BAIN_DB_BEAUTY'),"
    "   hasSplitGames: bundle.includes('BAIN_DB_GAMES'),"
    "   hasIndexFirstApplies: bundle.includes('indexFirstApplies'),"
    "   hasCacheV31u: bundle.includes('sc:v31u'),"
    "   hasListenLine: bundle.includes('LISTEN_LINE') || bundle.includes(\"I'm listening\"),"
    "   hasNudge: bundle.includes('NUDGE_LINES') || bundle.includes('nudgeLater'),"
    "   hasGreetWatchdog: bundle.includes('greetWatchdog') || bundle.includes('GREET_WATCHDOG_MS'),"
    "   hasMapLimit10Enrich: bundle.includes('mapLimit(list, 10'),"
    "   hasMapLimit10MonthMem: bundle.includes('mapLimitLocal(items || [], 10'),"
    "   hasFeedItemsLive: bundle.includes('feedItemsLive'),"
    "   hasFeedOverlap: bundle.includes('feedP'),"
    "   hasSweepParallel: bundle.includes('Promise.all(pages.map'),"
    "   versions: vlist };"
    "}"
)
args = {"code": code}
proc = subprocess.run(
    ["/opt/hatch/bin/cloudflare", "execute", "--arguments-json", json.dumps(args)],
    capture_output=True, text=True, timeout=1500,
)
print("STDOUT:", proc.stdout[:6000])
print("STDERR:", proc.stderr[:2000])
print("RC:", proc.returncode)
