/**
 * Watch Folder — bootstrap entry point.
 *
 * All the real logic lives in watcher.js; this file just wires up the
 * plugin lifecycle hooks Zotero calls.
 */

var WatchFolder;

const FTL = 'watch-folder.ftl';

function install() {}

function uninstall() {}

async function startup({ id, version, rootURI }) {
	// allowUnsafeURL: from Zotero 11 (Firefox 153) the script loader refuses to load
	// from inside an XPI without it. ignoreCache: always run the version just installed.
	Services.scriptloader.loadSubScriptWithOptions(rootURI + 'watcher.js', {
		allowUnsafeURL: true,
		ignoreCache: true,
	});
	WatchFolder.init({ id, version, rootURI });

	// Zotero only calls onMainWindowLoad for windows opened from now on, so windows that
	// are already open (i.e. when installing or updating) need their strings added here.
	for (let window of Zotero.getMainWindows()) {
		if (window.document.readyState === 'complete') addStrings(window);
	}

	await WatchFolder.registerUI();
	WatchFolder.start();
}

function shutdown() {
	if (!WatchFolder) return;
	WatchFolder.stop();
	WatchFolder.unregisterUI();
	for (let window of Zotero.getMainWindows()) {
		removeStrings(window);
	}
	WatchFolder = undefined;
}

// Windows can open and close repeatedly during a session, and Zotero 11 allows
// several at once.
function onMainWindowLoad({ window }) {
	addStrings(window);
}

function onMainWindowUnload({ window }) {
	removeStrings(window);
}

// Make the .ftl strings (currently just the Tools menu label) available to a window.
function addStrings(window) {
	window.MozXULElement.insertFTLIfNeeded(FTL);
}

function removeStrings(window) {
	window.document.querySelector(`[href="${FTL}"]`)?.remove();
}
