/**
 * Watch Folder — main logic.
 *
 * Polls a folder for new PDFs. For each one it:
 *   1. imports it into Zotero (into a chosen collection),
 *   2. moves the original into an "imported" subfolder,
 *   3. runs Zotero's own "Retrieve Metadata" on the new attachment.
 *
 * Loaded into the bootstrap scope by bootstrap.js, so `Zotero`, `Services`,
 * `IOUtils` and `PathUtils` are all available as globals.
 */

WatchFolder = {
	id: null,
	version: null,
	rootURI: null,
	initialized: false,

	prefPaneID: null,
	menuID: null,

	// A file is only imported once it looks finished being written: either its
	// size was the same on the previous poll, or it hasn't been touched in a while.
	SETTLE_MS: 10000,

	PREF: {
		enabled: 'extensions.zotero-watch-folder.enabled',
		folder: 'extensions.zotero-watch-folder.folder',
		collection: 'extensions.zotero-watch-folder.collectionKey',
		interval: 'extensions.zotero-watch-folder.interval',
		recognize: 'extensions.zotero-watch-folder.retrieveMetadata',
	},

	_running: false,
	_scanning: false,
	_sizes: new Map(),

	init({ id, version, rootURI }) {
		if (this.initialized) return;
		this.id = id;
		this.version = version;
		this.rootURI = rootURI;
		this.initialized = true;
		// So the preferences pane, which runs in its own global scope, can reach us.
		Zotero.WatchFolder = this;
	},

	/* ------------------------------------------------------------------ UI */

	async registerUI() {
		this.prefPaneID = await Zotero.PreferencePanes.register({
			pluginID: this.id,
			src: this.rootURI + 'prefs.xhtml',
			scripts: [this.rootURI + 'prefsPane.js'],
			label: 'Watch Folder',
			// Passed explicitly so registration doesn't depend on icon lookup
			image: this.rootURI + 'icon.svg',
		});

		// Tools ▸ Scan Watch Folder Now (Zotero 8+ menu API)
		if (Zotero.MenuManager) {
			this.menuID = Zotero.MenuManager.registerMenu({
				menuID: 'watch-folder-tools-menu',
				pluginID: this.id,
				target: 'main/menubar/tools',
				menus: [{
					menuType: 'menuitem',
					l10nID: 'watch-folder-scan-now',
					onCommand: () => {
						this.scan({ manual: true }).catch(e => Zotero.logError(e));
					},
				}],
			});
		}
	},

	unregisterUI() {
		try {
			if (this.prefPaneID) Zotero.PreferencePanes.unregister(this.prefPaneID);
			if (this.menuID) Zotero.MenuManager.unregisterMenu(this.menuID);
		}
		catch (e) {
			Zotero.logError(e);
		}
		this.prefPaneID = null;
		this.menuID = null;
		delete Zotero.WatchFolder;
	},

	/* --------------------------------------------------------------- Loop */

	start() {
		if (this._running) return;
		this._running = true;
		this._loop().catch(e => Zotero.logError(e));
	},

	stop() {
		this._running = false;
	},

	async _loop() {
		await Zotero.initializationPromise;
		while (this._running) {
			if (Zotero.Prefs.get(this.PREF.enabled, true)) {
				try {
					await this.scan();
				}
				catch (e) {
					Zotero.logError(e);
				}
			}
			let seconds = Math.max(5, parseInt(Zotero.Prefs.get(this.PREF.interval, true)) || 15);
			await Zotero.Promise.delay(seconds * 1000);
		}
	},

	/* ------------------------------------------------------------- Scanning */

	/**
	 * Look through the watch folder and import anything new.
	 * @param {Boolean} [manual] - true when triggered from the menu or prefs button
	 */
	async scan({ manual = false } = {}) {
		if (this._scanning) return 0;

		let dir = Zotero.Prefs.get(this.PREF.folder, true);
		if (!dir) {
			if (manual) this.popup('No folder is being watched yet — set one in Settings → Watch Folder.');
			return 0;
		}
		if (!(await IOUtils.exists(dir))) {
			Zotero.debug(`Watch Folder: folder does not exist: ${dir}`);
			if (manual) this.popup(`Folder not found: ${dir}`);
			return 0;
		}

		this._scanning = true;
		let imported = 0;
		try {
			let now = Date.now();
			let seen = new Set();
			let ready = [];

			for (let path of await IOUtils.getChildren(dir)) {
				if (!path.toLowerCase().endsWith('.pdf')) continue;

				let info;
				try {
					info = await IOUtils.stat(path);
				}
				catch (e) {
					continue; // disappeared mid-scan
				}
				if (info.type !== 'regular' || !info.size) continue;

				seen.add(path);
				let settled = this._sizes.get(path) === info.size
					|| (now - info.lastModified > this.SETTLE_MS);
				this._sizes.set(path, info.size);
				if (settled) ready.push(path);
			}

			// Forget files that are no longer there
			for (let path of [...this._sizes.keys()]) {
				if (!seen.has(path)) this._sizes.delete(path);
			}

			for (let path of ready) {
				this._sizes.delete(path);
				try {
					await this.importFile(path);
					imported++;
				}
				catch (e) {
					Zotero.logError(e);
					this.popup(`Could not import ${PathUtils.filename(path)} — see the Zotero debug log.`);
				}
			}
		}
		finally {
			this._scanning = false;
		}

		if (manual && !imported) this.popup('No new PDFs found.');
		return imported;
	},

	/* ------------------------------------------------------------ Importing */

	async importFile(path) {
		let filename = PathUtils.filename(path);
		Zotero.debug(`Watch Folder: importing ${filename}`);

		let libraryID = Zotero.Libraries.userLibraryID;
		let collections = [];
		let key = Zotero.Prefs.get(this.PREF.collection, true);
		if (key) {
			let collection = Zotero.Collections.getByLibraryAndKey(libraryID, key);
			if (collection) {
				collections.push(collection.id);
			}
			else {
				Zotero.logError(new Error(`Watch Folder: collection ${key} no longer exists`));
			}
		}

		// Zotero copies the file into its own storage, so the original is free to move.
		let attachment = await Zotero.Attachments.importFromFile({
			file: path,
			libraryID,
			collections,
			contentType: 'application/pdf',
		});

		await this._moveToImported(path);
		this.popup(`Added ${filename}`);

		// Zotero's own "Retrieve Metadata": creates a parent item from the PDF's
		// DOI/ISBN/arXiv ID and moves it into the same collection.
		if (Zotero.Prefs.get(this.PREF.recognize, true)
				&& Zotero.RecognizeDocument
				&& Zotero.RecognizeDocument.canRecognize(attachment)) {
			try {
				await Zotero.RecognizeDocument.recognizeItems([attachment]);
			}
			catch (e) {
				Zotero.logError(e); // leave the bare attachment in place
			}
		}

		return attachment;
	},

	async _moveToImported(path) {
		let destDir = PathUtils.join(PathUtils.parent(path), 'imported');
		await IOUtils.makeDirectory(destDir, { ignoreExisting: true });

		let name = PathUtils.filename(path);
		let dest = PathUtils.join(destDir, name);
		if (await IOUtils.exists(dest)) {
			let dot = name.lastIndexOf('.');
			let base = dot > 0 ? name.slice(0, dot) : name;
			let ext = dot > 0 ? name.slice(dot) : '';
			dest = PathUtils.join(destDir, `${base}-${Date.now()}${ext}`);
		}
		await IOUtils.move(path, dest);
	},

	/* --------------------------------------------------------------- Notice */

	popup(message) {
		Zotero.debug(`Watch Folder: ${message}`);
		try {
			let pw = new Zotero.ProgressWindow();
			pw.changeHeadline('Watch Folder');
			pw.addDescription(message);
			pw.show();
			pw.startCloseTimer(4000);
		}
		catch (e) {
			// No main window open — the debug line above is enough.
		}
	},
};
