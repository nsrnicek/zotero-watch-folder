/**
 * Watch Folder — preferences pane script.
 *
 * Runs in the pane's own global scope, before the markup in prefs.xhtml is added
 * to the document.
 */

const WatchFolderPrefs = {
	initialized: false,

	PREF: {
		enabled: 'extensions.zotero-watch-folder.enabled',
		folder: 'extensions.zotero-watch-folder.folder',
		collection: 'extensions.zotero-watch-folder.collectionKey',
		interval: 'extensions.zotero-watch-folder.interval',
		recognize: 'extensions.zotero-watch-folder.retrieveMetadata',
	},

	init() {
		if (this.initialized) return;

		this.enabledEl = document.getElementById('watch-folder-enabled');
		this.pathEl = document.getElementById('watch-folder-path');
		this.chooseEl = document.getElementById('watch-folder-choose');
		this.collectionEl = document.getElementById('watch-folder-collection');
		this.intervalEl = document.getElementById('watch-folder-interval');
		this.recognizeEl = document.getElementById('watch-folder-recognize');
		this.scanEl = document.getElementById('watch-folder-scan');
		this.statusEl = document.getElementById('watch-folder-status');

		this.initialized = true;

		this.populateCollections();
		this.load();

		this.enabledEl.addEventListener('command', () => {
			Zotero.Prefs.set(this.PREF.enabled, this.enabledEl.checked, true);
		});
		this.recognizeEl.addEventListener('command', () => {
			Zotero.Prefs.set(this.PREF.recognize, this.recognizeEl.checked, true);
		});
		this.collectionEl.addEventListener('command', () => {
			Zotero.Prefs.set(this.PREF.collection, this.collectionEl.value || '', true);
		});
		this.intervalEl.addEventListener('change', () => {
			let seconds = Math.min(3600, Math.max(5, parseInt(this.intervalEl.value) || 15));
			this.intervalEl.value = seconds;
			Zotero.Prefs.set(this.PREF.interval, seconds, true);
		});
		this.chooseEl.addEventListener('command', () => {
			this.chooseFolder().catch(e => Zotero.logError(e));
		});
		this.scanEl.addEventListener('command', () => {
			this.scanNow().catch(e => Zotero.logError(e));
		});
	},

	load() {
		this.enabledEl.checked = !!Zotero.Prefs.get(this.PREF.enabled, true);
		this.recognizeEl.checked = !!Zotero.Prefs.get(this.PREF.recognize, true);
		this.pathEl.value = Zotero.Prefs.get(this.PREF.folder, true) || '';
		this.intervalEl.value = parseInt(Zotero.Prefs.get(this.PREF.interval, true)) || 15;

		let key = Zotero.Prefs.get(this.PREF.collection, true) || '';
		this.collectionEl.value = key;
		// Selected collection was deleted or lives in another library
		if (this.collectionEl.selectedIndex === -1) {
			this.collectionEl.selectedIndex = 0;
			Zotero.Prefs.set(this.PREF.collection, '', true);
		}
	},

	populateCollections() {
		let popup = this.collectionEl.querySelector('menupopup');
		popup.replaceChildren();
		popup.appendChild(this.makeItem('', 'None — add to the library root'));

		let libraryID = Zotero.Libraries.userLibraryID;
		let rows = Zotero.Collections.getByLibrary(libraryID, true)
			.map(collection => ({ key: collection.key, label: this.pathFor(collection) }));
		rows.sort((a, b) => a.label.localeCompare(b.label));

		for (let row of rows) {
			popup.appendChild(this.makeItem(row.key, row.label));
		}
	},

	makeItem(value, label) {
		let item = document.createXULElement('menuitem');
		item.setAttribute('value', value);
		item.setAttribute('label', label);
		return item;
	},

	/** "Parent › Child › Grandchild", so nested collections are distinguishable */
	pathFor(collection) {
		let parts = [collection.name];
		let parentID = collection.parentID;
		while (parentID) {
			let parent = Zotero.Collections.get(parentID);
			if (!parent) break;
			parts.unshift(parent.name);
			parentID = parent.parentID;
		}
		return parts.join(' › ');
	},

	async chooseFolder() {
		let { FilePicker } = ChromeUtils.importESModule(
			'chrome://zotero/content/modules/filePicker.mjs');
		let fp = new FilePicker();
		fp.init(window, 'Select the folder to watch', fp.modeGetFolder);

		let current = Zotero.Prefs.get(this.PREF.folder, true);
		if (current) {
			try {
				fp.displayDirectory = current;
			}
			catch (e) {} // folder has since been deleted
		}

		if (await fp.show() !== fp.returnOK) return;
		Zotero.Prefs.set(this.PREF.folder, fp.file, true);
		this.pathEl.value = fp.file;
	},

	async scanNow() {
		let plugin = Zotero.WatchFolder;
		if (!plugin) return;

		this.scanEl.disabled = true;
		this.statusEl.textContent = 'Scanning…';
		try {
			let count = await plugin.scan({ manual: true });
			this.statusEl.textContent = count
				? `Imported ${count} file${count === 1 ? '' : 's'}.`
				: 'Nothing new.';
		}
		catch (e) {
			this.statusEl.textContent = 'Scan failed — see the debug log.';
			throw e;
		}
		finally {
			this.scanEl.disabled = false;
		}
	},
};

// Zotero dispatches 'load' on the pane's root element once its markup is in place. The
// event doesn't bubble, so listen in the capture phase. (An inline onload attribute
// would also work today, but Zotero is phasing inline handlers out.)
document.addEventListener('load', (event) => {
	if (event.target.id === 'watch-folder-prefpane') WatchFolderPrefs.init();
}, true);
