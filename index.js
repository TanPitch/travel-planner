const DEFAULT_CATEGORIES = [
    { id: "cat_1", name: "Sightseeing", icon: "fa-camera", color: "#ef4444" },
    { id: "cat_2", name: "Food", icon: "fa-utensils", color: "#f59e0b" },
    { id: "cat_3", name: "Stay", icon: "fa-bed", color: "#3b82f6" },
    { id: "cat_4", name: "Transport", icon: "fa-train", color: "#64748b" },
];

Coloris({
  theme: 'polaroid',
  themeMode: 'auto',
  format: 'mixed',
  alpha: false,
  swatches: [
    'DarkSlateGray',
    '#2a9d8f',
    '#e9c46a',
    'coral',
    'rgb(231, 111, 81)',
    'Crimson',
    '#023e8a',
    '#0077b6',
    'hsl(194, 100%, 39%)',
    '#00b4d8',
    '#48cae4'
  ],
  onChange: (color, inputEl) => {
    const id = document.querySelector("inputEl").dataset.bind;
    const bind = document.querySelector(id);

    if (bind) bind.value = color;
    // console.log(inputEl)
    // console.log(`The new color is ${color}`);
  },
});

const app = {
    data: {
        trips: [],
        activeTripId: null,
        expandedTrips: [],
        darkMode: false,
        viewMode: "list", // 'list' or 'timeline'
        filters: {
            catId: "all",
            date: "all",
            showRoute: true,
            routeColor: "#2563eb",
        },
    },
    // State to track editing
    editingTripId: null,
    map: null,
    routingControl: null,
    markers: [],
    draggedItemIndex: null,
    currentLightbox: { images: [], index: 0 },

    init() {
        const saved = localStorage.getItem("voyageUltimateStable");
        if (saved) this.data = JSON.parse(saved);

        if (this.data.darkMode) document.body.classList.add("dark-mode");

        this.initMap();
        this.renderTripList();
        this.setupEventListeners();
        this.updateViewButtons();
    },

    save() {
        localStorage.setItem("voyageUltimateStable", JSON.stringify(this.data));
        this.renderTripList();
    },

    // --- Map & Routing ---
    initMap() {
        this.map = L.map("map").setView([20, 0], 2);
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: "© OpenStreetMap",
        }).addTo(this.map);

        this.routingControl = L.Routing.control({
            routeWhileDragging: false,
            addWaypoints: false,
            draggableWaypoints: false,
            fitSelectedRoutes: true,
            showAlternatives: false,
            lineOptions: {
                styles: [
                    { color: this.data.filters.routeColor, opacity: 0.7, weight: 6, dashArray: "10, 10" },
                ],
                extendToWaypoints: false,
                missingRouteTolerance: 0,
            },
            createMarker: function () {
                return null;
            },
            router: L.Routing.osrmv1({
                serviceUrl: "https://router.project-osrm.org/route/v1",
            }),
        }).addTo(this.map);

        this.map.on("click", async (e) => {
            if (!this.data.activeTripId) return this.showToast("Select a trip first!", "error");
            this.openLocationModal(e.latlng);
            await this.fetchAddress(e.latlng.lat, e.latlng.lng);
        });
    },

    async fetchAddress(lat, lng) {
        const nameInput = document.getElementById("loc-name");
        const spinner = document.getElementById("fetch-spinner");

        nameInput.value = "Fetching details...";
        spinner.style.display = "inline-block";

        try {
            const res = await fetch(
                `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}`
            );
            const data = await res.json();

            let name = data.display_name.split(",")[0] || "Unknown Location";
            nameInput.value = name;

            const catSelect = document.getElementById("loc-cat-id");
            const lowerName = data.display_name.toLowerCase();
            if (lowerName.includes("hotel") || lowerName.includes("inn")) catSelect.value = "cat_3";
            else if (
                lowerName.includes("restaurant") ||
                lowerName.includes("cafe") ||
                lowerName.includes("food")
            )
                catSelect.value = "cat_2";
            else if (lowerName.includes("station") || lowerName.includes("airport"))
                catSelect.value = "cat_4";
        } catch (err) {
            nameInput.value = "Unknown Location";
        } finally {
            spinner.style.display = "none";
        }
    },

    async autoFetchWiki() {
        const name = document.getElementById("loc-name").value;
        if (!name) return;

        try {
            const res = await fetch(
                `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(name)}`
            );
            const data = await res.json();

            if (data.type === "standard") {
                const notes = document.getElementById("loc-notes");
                if (!notes.value) notes.value = data.extract;

                const imgInput = document.getElementById("loc-images");
                if (!imgInput.value && data.thumbnail.source) {
                    imgInput.value = data.originalimage ? data.originalimage.source : data.thumbnail.source;
                }
                const linkInput = document.getElementById("loc-link");
                if (!linkInput.value) linkInput.value = data.content_urls.desktop.page;

                this.showToast("Details fetched from Wikipedia!");
            } else {
                this.showToast("No Wikipedia entry found.", "error");
            }
        } catch (e) {
            this.showToast("Wikipedia API Error", "error");
        }
    },

    async updateRoute() {
        // Apply Filter
        const routeColor = this.data.filters.routeColor;
        const showRoute = this.data.filters.showRoute;

        if (this.routingControl) {
            this.routingControl.options.lineOptions.styles[0].color = routeColor;
            this.routingControl.options.lineOptions.styles[0].opacity = showRoute ? 0.7 : 0;
        }

        this.markers.forEach((m) => this.map.removeLayer(m));
        this.markers = [];

        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip || trip.locations.length === 0) {
            this.routingControl.setWaypoints([]);
            return;
        }

        const latlngs = trip.locations.map((loc) => L.latLng(loc.lat, loc.lng));
        const categoriesMap = {};
        trip.categories.forEach((c) => (categoriesMap[c.id] = c));

        trip.locations.forEach((loc, index) => {
            const cat = categoriesMap[loc.catId] || { icon: "fa-map-pin", color: "#666" };
            const customIcon = L.divIcon({
                className: "custom-pin-container",
                html: `<div class="custom-pin" style="background-color: ${cat.color}; width: 32px; height: 32px; border-radius: 50%; display: flex; align-items: center; justify-content: center; border: 2px solid white; box-shadow: 0 2px 5px rgba(0,0,0,0.3);">
                                   <i class="fa-solid ${cat.icon}" style="color: white; font-size: 14px;"></i>
                               </div>`,
                iconSize: [32, 32],
                iconAnchor: [16, 32],
            });

            const mainImg = loc.images && loc.images.split(",").length > 0 ? loc.images.split(",")[0] : "";
            const taLink = `https://www.tripadvisor.com/Search?q=${encodeURIComponent(loc.name)}`;

            const marker = L.marker([loc.lat, loc.lng], { icon: customIcon })
                .bindPopup(
                    `
                            <div style="min-width: 220px;">
                                ${
                                    mainImg
                                        ? `<img src="${mainImg}" style="width:100%; height:120px; object-fit:cover; border-radius:4px; margin-bottom:8px;">`
                                        : ""
                                }
                                <h3 style="margin:0 0 5px 0;">${loc.name}</h3>
                                <div style="font-size:12px; color:${
                                    cat.color
                                }; margin-bottom:5px; font-weight:bold;">
                                    <i class="fa-solid ${cat.icon}"></i> ${cat.name}
                                </div>
                                ${
                                    loc.price
                                        ? `<div style="font-size:13px; color:#22c55e; font-weight:bold;">${loc.price}</div>`
                                        : ""
                                }
                                ${
                                    loc.hours
                                        ? `<div style="font-size:11px; color:#666; margin-bottom:5px;"><i class="fa-regular fa-clock"></i> ${loc.hours}</div>`
                                        : ""
                                }
                                <p style="margin:5px 0; font-size:13px; line-height:1.4;">${
                                    loc.notes
                                        ? loc.notes.substring(0, 100) + (loc.notes.length > 100 ? "..." : "")
                                        : ""
                                }</p>
                                
                                <div style="display:flex; gap:5px; margin-top:10px;">
                                    ${
                                        loc.link
                                            ? `<a href="${loc.link}" target="_blank" class="loc-badage" style="flex:1; text-align:center; text-decoration:none; color:white; font-size:12px;">Website/Ticket</a>`
                                            : ""
                                    }
                                    <a href="${taLink}" target="_blank" style="flex:1; background:#00af87; color:white; padding:6px; border-radius:4px; text-align:center; text-decoration:none; font-size:12px;">TripAdvisor</a>
                                </div>

                                
                                
                                <button onclick="app.editLocation(${index})" style="margin-top:8px; width:100%; background:#eee; border:none; padding:5px; border-radius:4px; cursor:pointer;"><i class="fa-solid fa-pen" style="color:var(--text-muted)"></i> Edit</button>
                            </div>
                        `
                )
                .addTo(this.map);
            this.markers.push(marker);
        });

        this.routingControl.setWaypoints(latlngs);

        if (latlngs.length > 1 && showRoute) {
            await this.fetchAndSetETAs(latlngs, trip);
        } else {
            trip.locations.forEach((l) => (l.eta = null));
        }
    },

    async fetchAndSetETAs(latlngs, trip) {
        const coords = latlngs.map((ll) => `${ll.lng},${ll.lat}`).join(";");
        const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full`;

        try {
            const res = await fetch(url);
            const data = await res.json();
            if (data.code === "Ok" && data.routes.length > 0) {
                const legs = data.routes[0].legs;
                for (let i = 0; i < legs.length; i++) {
                    trip.locations[i].eta = this.formatDuration(legs[i].duration);
                }
            } else {
                throw new Error("Route not found");
            }
        } catch (e) {
            trip.locations.forEach((l) => (l.eta = null));
            console.warn("ETA Fetch failed", e);
        }
    },

    formatDuration(seconds) {
        if (!seconds) return "";
        const h = Math.floor(seconds / 3600);
        const m = Math.floor((seconds % 3600) / 60);
        if (h > 0) return `${h}h ${m}m`;
        return `${m} min`;
    },

    // --- Sidebar Logic ---
    renderTripList() {
        const listEl = document.getElementById("trip-list");
        const countEl = document.getElementById("trip-count");
        countEl.textContent = `${this.data.trips.length} trips`;

        listEl.innerHTML = "";

        if (this.data.trips.length === 0) {
            listEl.innerHTML = `<div id="empty-state" style="text-align: center; padding: 2rem; color: var(--text-muted);"><i class="fa-regular fa-map" style="font-size: 2rem; margin-bottom: 0.5rem; display:block;"></i><p>No trips yet.</p></div>`;
            return;
        }

        this.data.trips.forEach((trip) => {
            // Safety Check
            if (!trip.locations) trip.locations = [];
            if (!trip.categories) trip.categories = JSON.parse(JSON.stringify(DEFAULT_CATEGORIES));

            const isExpanded = this.data.expandedTrips.includes(trip.id);
            const isActive = trip.id === this.data.activeTripId;

            const card = document.createElement("div");
            card.id = `trip-card-${trip.id}`;
            card.className = `trip-card ${isActive ? "active" : ""} ${isExpanded ? "expanded" : ""}`;

            // Trip Header
            const coverHtml = trip.coverImage
                ? `<img src="${trip.coverImage}" class="trip-cover-mini">`
                : `<div class="trip-cover-mini" style="display:flex;align-items:center;justify-content:center;color:var(--text-muted);"><i class="fa-solid fa-map"></i></div>`;

            card.innerHTML = `
                        <div class="trip-summary" onclick="app.selectTrip('${trip.id}')">
                            ${coverHtml}
                            <div class="trip-info">
                                <h4>${
                                    trip.name
                                } <i class="fa-solid fa-pen" style="font-size:0.7em; opacity:0.5; cursor:pointer;" onclick="event.stopPropagation(); app.editTrip('${
                trip.id
            }')"></i></h4>
                                <p>${trip.locations.length} stops</p>
                            </div>
                            <div class="trip-actions">
                                <button class="icon-btn" onclick="event.stopPropagation(); app.toggleExpand('${
                                    trip.id
                                }')"><i class="fa-solid ${
                isExpanded ? "fa-chevron-up" : "fa-chevron-down"
            }"></i></button>
                                <button class="icon-btn delete" title="Delete Trip" onclick="event.stopPropagation(); app.deleteTrip('${
                                    trip.id
                                }')"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `;

            if (isExpanded) {
                // Filters Toolbar
                if (isActive) {
                    const toolbar = document.createElement("div");
                    toolbar.className = "trip-toolbar";
                    toolbar.innerHTML = `
                                <select class="tool-select" onchange="app.filterTrip(this.value, 'catId')">
                                    <option value="all">All Types</option>
                                    ${trip.categories
                                        .map(
                                            (c) =>
                                                `<option value="${c.id}" ${
                                                    this.data.filters.catId === c.id ? "selected" : ""
                                                }>${c.name}</option>`
                                        )
                                        .join("")}
                                </select>
                                <select class="tool-select" onchange="app.filterTrip(this.value, 'date')">
                                    <option value="all">All Dates</option>
                                    ${[...new Set(trip.locations.map((l) => l.date))]
                                        .sort()
                                        .map(
                                            (d) =>
                                                `<option value="${d}" ${
                                                    this.data.filters.date === d ? "selected" : ""
                                                }>${d}</option>`
                                        )
                                        .join("")}
                                </select>
                                <div style="display:flex; align-items:center; gap:5px; font-size:0.8rem;">
                                    <input type="checkbox" ${
                                        this.data.filters.showRoute ? "checked" : ""
                                    } onchange="app.toggleRoute(this.checked)"> Route
                                    <input type="color" value="${
                                        this.data.filters.routeColor
                                    }" onchange="app.changeRouteColor(this.value)" title="Route Color">
                                </div>
                            `;
                    card.appendChild(toolbar);
                }

                const contentDiv = document.createElement("div");

                if (this.data.viewMode === "list") {
                    contentDiv.className = "location-list";
                    contentDiv.id = `location-list-${trip.id}`;
                    this.renderListView(trip, contentDiv);
                } else {
                    contentDiv.className = "timeline-container";
                    this.renderTimelineView(trip, contentDiv);
                }

                card.appendChild(contentDiv);
            }
            listEl.appendChild(card);
        });
    },

    renderListView(trip, container) {
        container.innerHTML = "";
        const filteredLocs = trip.locations.filter((loc) => {
            const matchCat = this.data.filters.catId === "all" || loc.catId === this.data.filters.catId;
            const matchDate = this.data.filters.date === "all" || loc.date === this.data.filters.date;
            return matchCat && matchDate;
        });

        if (filteredLocs.length === 0) {
            container.innerHTML = `<div style="padding:1rem; text-align:center; font-size:0.8rem; color:var(--text-muted);">No stops match filters.</div>`;
            return;
        }

        let lastDate = null;
        let lastCatId = null;

        filteredLocs.forEach((loc) => {
            const realIndex = trip.locations.indexOf(loc);

            // Date Header
            const dateStr = loc.date || "No Date";
            if (dateStr !== lastDate) {
                const header = document.createElement("div");
                header.className = "group-header header-date";
                header.textContent = dateStr;
                container.appendChild(header);
                lastDate = dateStr;
                lastCatId = null;
            }

            // Category Header
            if (loc.catId !== lastCatId) {
                const cat = trip.categories.find((c) => c.id === loc.catId);
                if (cat) {
                    const catHeader = document.createElement("div");
                    catHeader.className = "group-header header-cat";
                    catHeader.innerHTML = `<i class="fa-solid ${cat.icon}"></i> ${cat.name}`;
                    container.appendChild(catHeader);
                    lastCatId = loc.catId;
                }
            }

            const item = document.createElement("div");
            item.className = "location-item";
            item.draggable = true;
            item.dataset.index = realIndex;

            item.addEventListener("dragstart", (e) => {
                this.draggedItemIndex = realIndex;
                e.dataTransfer.effectAllowed = "move";
                item.style.opacity = "0.5";
            });
            item.addEventListener("dragend", () => {
                item.style.opacity = "1";
                this.draggedItemIndex = null;
            });
            item.addEventListener("dragover", (e) => {
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
            });
            item.addEventListener("drop", (e) => {
                e.preventDefault();
                const toIndex = parseInt(item.dataset.index);
                if (this.draggedItemIndex !== null && this.draggedItemIndex !== toIndex) {
                    this.reorderLocations(this.draggedItemIndex, toIndex);
                }
            });

            const cat = trip.categories.find((c) => c.id === loc.catId) || {
                color: "#ccc",
                name: "?",
                icon: "fa-circle",
            };
            const images = loc.images ? loc.images.split(",").map((s) => s.trim()) : [];

            // Auto Image Logic
            let thumbContent = "";
            if (images.length > 0) {
                thumbContent = `<img src="${images[0]}" class="loc-thumb-img" onclick="event.stopPropagation(); app.openLightbox('${realIndex}')" alt="thumb">`;
            } else {
                thumbContent = `<div class="loc-thumb-placeholder"><i class="fa-solid ${cat.icon}"></i></div>`;
            }

            const etaHtml = loc.eta
                ? `<div class="eta-box"><i class="fa-solid fa-car-side"></i> ${loc.eta} to next</div>`
                : "";
            const linkHtml = loc.link
                ? `<a href="${loc.link}" target="_blank" class="loc-badge"><i class="fa-solid fa-link"></i> Link</a>`
                : "";

            item.innerHTML = `
                        <div class="drag-handle"><i class="fa-solid fa-grip-vertical"></i></div>
                        <div class="loc-thumbs">
                            ${thumbContent}
                        </div>
                        <div class="loc-details" onclick="app.focusLocation(${realIndex})">
                            <div class="loc-name">
                                <span style="width:10px; height:10px; border-radius:50%; background:${
                                    cat.color
                                }; display:inline-block;"></span>
                                ${loc.name}
                            </div>
                            <div class="loc-meta">
                                ${loc.price ? `<span class="loc-badge price">${loc.price}</span>` : ""}
                                ${loc.hours ? `<span class="loc-badge hours">${loc.hours}</span>` : ""}
                                ${linkHtml}
                            </div>
                            ${etaHtml}
                        </div>
                        <button class="icon-btn" onclick="event.stopPropagation(); app.editLocation(${realIndex})" style="align-self: flex-start;">
                            <i class="fa-solid fa-pen"></i>
                        </button>
                    `;
            container.appendChild(item);
        });
    },

    renderTimelineView(trip, container) {
        container.innerHTML = "";
        const filteredLocs = trip.locations.filter((loc) => {
            const matchCat = this.data.filters.catId === "all" || loc.catId === this.data.filters.catId;
            const matchDate = this.data.filters.date === "all" || loc.date === this.data.filters.date;
            return matchCat && matchDate;
        });

        const groups = {};
        filteredLocs.forEach((loc) => {
            const date = loc.date || "No Date";
            if (!groups[date]) groups[date] = [];
            groups[date].push(loc);
        });

        Object.keys(groups)
            .sort()
            .forEach((date) => {
                const block = document.createElement("div");
                block.className = "day-block";
                block.innerHTML = `<div class="day-header">${date}</div>`;

                groups[date].forEach((loc) => {
                    const realIndex = trip.locations.indexOf(loc);
                    const cat = trip.categories.find((c) => c.id === loc.catId) || {
                        color: "#ccc",
                        icon: "fa-circle",
                    };
                    const images = loc.images ? loc.images.split(",").map((s) => s.trim()) : [];
                    let thumbContent =
                        images.length > 0
                            ? `<img src="${images[0]}" style="width:30px;height:30px;border-radius:50%;object-fit:cover;">`
                            : `<div style="width:30px;height:30px;border-radius:50%;background:${cat.color};color:white;display:flex;align-items:center;justify-content:center;font-size:0.8rem;"><i class="fa-solid ${cat.icon}"></i></div>`;

                    const item = document.createElement("div");
                    item.className = "location-item";
                    item.style.padding = "0.5rem";
                    item.innerHTML = `
                            <div style="margin-right:10px;">${thumbContent}</div>
                            <div class="loc-details" onclick="app.focusLocation(${realIndex})">
                                <div class="loc-name" style="font-size:0.9rem;">${loc.name}</div>
                                <div class="loc-meta">${loc.price || ""} ${loc.hours || ""}</div>
                            </div>
                            <button class="icon-btn" onclick="event.stopPropagation(); app.editLocation(${realIndex})"><i class="fa-solid fa-pen"></i></button>
                        `;
                    block.appendChild(item);
                });
                container.appendChild(block);
            });
    },

    toggleExpand(tripId) {
        const card = document.getElementById(`trip-card-${tripId}`);
        if (!card) return;

        if (card.classList.contains("expanded")) {
            card.classList.remove("expanded");
            this.data.expandedTrips = this.data.expandedTrips.filter((id) => id !== tripId);
            const list = document.getElementById(`location-list-${tripId}`);
            if (list) list.remove();
        } else {
            card.classList.add("expanded");
            this.data.expandedTrips.push(tripId);
            this.renderTripList();
        }
        this.save();
    },

    reorderLocations(fromIndex, toIndex) {
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip) return;
        const item = trip.locations.splice(fromIndex, 1)[0];
        trip.locations.splice(toIndex, 0, item);
        this.updateRoute();
        this.renderTripList();
    },

    // --- Filters ---
    filterTrip(val, type) {
        this.data.filters[type] = val;
        this.renderTripList();
    },
    toggleRoute(checked) {
        this.data.filters.showRoute = checked;
        this.updateRoute();
    },
    changeRouteColor(color) {
        this.data.filters.routeColor = color;
        this.updateRoute();
    },

    // --- Lightbox ---
    openLightbox(idx) {
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip) return;
        const loc = trip.locations[idx];
        const images = loc.images ? loc.images.split(",").map((s) => s.trim()) : [];

        if (images.length === 0) return;

        this.currentLightbox = { images, index: 0 };
        this.updateLightboxImage();
        document.getElementById("modal-lightbox").classList.add("open");
    },
    lightboxNav(dir) {
        const max = this.currentLightbox.images.length;
        let newIndex = this.currentLightbox.index + dir;
        if (newIndex < 0) newIndex = max - 1;
        if (newIndex >= max) newIndex = 0;
        this.currentLightbox.index = newIndex;
        this.updateLightboxImage();
    },
    updateLightboxImage() {
        const imgEl = document.getElementById("lightbox-img");
        imgEl.src = this.currentLightbox.images[this.currentLightbox.index];
    },
    closeLightbox() {
        document.getElementById("modal-lightbox").classList.remove("open");
    },

    // --- Core Actions ---
    createTrip(name, desc, cover) {
        const newTrip = {
            id: Date.now().toString(),
            name,
            desc,
            coverImage: cover,
            categories: JSON.parse(JSON.stringify(DEFAULT_CATEGORIES)),
            locations: [],
        };
        this.data.trips.unshift(newTrip);
        this.data.activeTripId = newTrip.id;
        this.data.expandedTrips.push(newTrip.id);
        this.save();
        this.updateRoute();
        this.showToast("Trip created!");
    },

    editTrip(id) {
        this.editingTripId = id; // Set state
        const trip = this.data.trips.find((t) => t.id === id);
        if (!trip) return;

        document.getElementById("trip-modal-title").textContent = "Edit Trip";
        document.getElementById("trip-name").value = trip.name;
        document.getElementById("trip-desc").value = trip.desc || "";
        document.getElementById("trip-cover").value = trip.coverImage || "";
        document.getElementById("btn-delete-trip").style.display = "block";

        document.getElementById("modal-trip").classList.add("open");
    },

    saveTripFromModal(e) {
        e.preventDefault();
        const name = document.getElementById("trip-name").value;
        const desc = document.getElementById("trip-desc").value;
        const cover = document.getElementById("trip-cover").value;

        if (this.editingTripId) {
            // Edit
            const trip = this.data.trips.find((t) => t.id === this.editingTripId);
            if (trip) {
                trip.name = name;
                trip.desc = desc;
                trip.coverImage = cover;
                this.showToast("Trip updated!");
            }
        } else {
            // Create
            this.createTrip(name, desc, cover);
        }
        this.closeModals();
        this.save();
    },

    deleteCurrentTrip() {
        if (this.editingTripId && confirm("Delete this trip?")) {
            this.deleteTrip(this.editingTripId);
            this.closeModals();
        }
    },

    selectTrip(id) {
        this.data.activeTripId = id;
        this.data.filters = { catId: "all", date: "all", showRoute: true, routeColor: "#2563eb" }; // Reset Filters
        this.save();
        this.renderTripList();
        this.updateRoute();
    },

    deleteTrip(id) {
        if (!confirm("Delete this trip?")) return;
        this.data.trips = this.data.trips.filter((t) => t.id !== id);
        if (this.data.activeTripId === id) {
            this.data.activeTripId = null;
            this.updateRoute();
        }
        this.save();
    },

    focusLocation(index) {
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (trip && this.markers[index]) {
            this.map.flyTo([trip.locations[index].lat, trip.locations[index].lng], 16);
            setTimeout(() => this.markers[index].openPopup(), 800);
        }
    },

    openLocationModal(latlng) {
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip) return;
        const select = document.getElementById("loc-cat-id");
        select.innerHTML = "";
        trip.categories.forEach((c) => {
            const opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            select.appendChild(opt);
        });

        document.getElementById("loc-edit-index").value = "-1";
        document.getElementById("loc-lat").value = latlng.lat;
        document.getElementById("loc-lng").value = latlng.lng;
        document.getElementById("loc-name").value = "Loading...";
        document.getElementById("loc-price").value = "";
        document.getElementById("loc-hours").value = "";
        document.getElementById("loc-images").value = "";
        document.getElementById("loc-link").value = "";
        document.getElementById("loc-notes").value = "";
        document.getElementById("loc-date").valueAsDate = new Date();
        document.getElementById("btn-delete-loc").style.display = "none";
        document.getElementById("loc-modal-title").textContent = "Add Location";

        document.getElementById("modal-location").classList.add("open");
    },

    editLocation(index) {
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip || !trip.locations[index]) return;
        const loc = trip.locations[index];
        const select = document.getElementById("loc-cat-id");
        select.innerHTML = "";
        trip.categories.forEach((c) => {
            const opt = document.createElement("option");
            opt.value = c.id;
            opt.textContent = c.name;
            select.appendChild(opt);
        });
        select.value = loc.catId;

        document.getElementById("loc-edit-index").value = index;
        document.getElementById("loc-lat").value = loc.lat;
        document.getElementById("loc-lng").value = loc.lng;
        document.getElementById("loc-name").value = loc.name;
        document.getElementById("loc-price").value = loc.price || "";
        document.getElementById("loc-hours").value = loc.hours || "";
        document.getElementById("loc-images").value = loc.images || "";
        document.getElementById("loc-link").value = loc.link || "";
        document.getElementById("loc-notes").value = loc.notes || "";
        document.getElementById("loc-date").value = loc.date || "";
        document.getElementById("btn-delete-loc").style.display = "block";
        document.getElementById("loc-modal-title").textContent = "Edit Location";
        document.getElementById("modal-location").classList.add("open");
    },

    saveLocation(e) {
        e.preventDefault();
        const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
        if (!trip) return;

        const index = parseInt(document.getElementById("loc-edit-index").value);
        const locData = {
            lat: parseFloat(document.getElementById("loc-lat").value),
            lng: parseFloat(document.getElementById("loc-lng").value),
            name: document.getElementById("loc-name").value,
            catId: document.getElementById("loc-cat-id").value,
            date: document.getElementById("loc-date").value,
            price: document.getElementById("loc-price").value,
            hours: document.getElementById("loc-hours").value,
            images: document.getElementById("loc-images").value,
            link: document.getElementById("loc-link").value,
            notes: document.getElementById("loc-notes").value,
            eta: null,
        };

        if (index === -1) {
            trip.locations.push(locData);
            this.showToast("Location added");
        } else {
            trip.locations[index] = locData;
            this.showToast("Location updated");
        }

        this.save();
        this.updateRoute();
        this.closeModals();
    },

    handleDeleteFromModal() {
        const index = parseInt(document.getElementById("loc-edit-index").value);
        if (index === -1) return;
        if (confirm("Delete this stop?")) {
            const trip = this.data.trips.find((t) => t.id === this.data.activeTripId);
            trip.locations.splice(index, 1);
            this.save();
            this.updateRoute();
            this.closeModals();
            this.showToast("Location deleted");
        }
    },

    closeModals() {
        document.querySelectorAll(".modal-overlay").forEach((el) => el.classList.remove("open"));
        // Reset Trip Edit State
        this.editingTripId = null;
    },

    openNewTripModal() {
        this.editingTripId = null; // Explicitly null for create
        document.getElementById("trip-modal-title").textContent = "Create New Trip";
        document.getElementById("form-trip").reset();
        document.getElementById("btn-delete-trip").style.display = "none";
        document.getElementById("modal-trip").classList.add("open");
    },

    // --- UI Toggles ---
    toggleDarkMode() {
        this.data.darkMode = !this.data.darkMode;
        document.body.classList.toggle("dark-mode", this.data.darkMode);
        const btn = document.getElementById("btn-dark-mode");
        btn.innerHTML = this.data.darkMode
            ? '<i class="fa-solid fa-sun"></i>'
            : '<i class="fa-solid fa-moon"></i>';
        this.save();
    },

    setViewMode(mode) {
        this.data.viewMode = mode;
        this.updateViewButtons();
        this.renderTripList();
    },

    updateViewButtons() {
        document
            .getElementById("btn-view-list")
            .classList.toggle("active-mode", this.data.viewMode === "list");
        document
            .getElementById("btn-view-timeline")
            .classList.toggle("active-mode", this.data.viewMode === "timeline");
    },

    // --- Share/Import ---
    shareData() {
        const json = JSON.stringify(this.data);
        navigator.clipboard.writeText(json).then(() => {
            this.showToast("Data copied to clipboard!");
        });
    },

    pasteData(input) {
        const json = input.value;
        if (!json) return;
        try {
            const data = JSON.parse(json);
            this.data = data;
            this.save();
            this.updateRoute();
            this.showToast("Data loaded!");
        } catch (e) {
            this.showToast("Invalid JSON", "error");
        }
        input.value = "";
    },

    setupEventListeners() {
        // Form Trip
        document.getElementById("form-trip").onsubmit = (e) => this.saveTripFromModal(e);

        // Form Location
        document.getElementById("form-location").onsubmit = (e) => this.saveLocation(e);

        document.querySelectorAll(".modal-overlay").forEach((overlay) => {
            overlay.addEventListener("click", (e) => {
                if (e.target === overlay) this.closeModals();
            });
        });
        document.getElementById("file-input").onchange = (e) => {
            if (e.target.files.length > 0) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    try {
                        this.data = JSON.parse(ev.target.result);
                        this.save();
                        this.updateRoute();
                        this.showToast("Data Imported!");
                    } catch (err) {
                        this.showToast("Invalid JSON", "error");
                    }
                };
                reader.readAsText(e.target.files[0]);
            }
        };
    },

    exportData() {
        const dataStr = JSON.stringify(this.data, null, 2);
        const blob = new Blob([dataStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `voyage_trip_${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
    },

    showToast(msg, type = "success") {
        const container = document.getElementById("toast-container");
        const toast = document.createElement("div");
        toast.className = "toast";
        toast.innerHTML = `<i class="fa-solid ${
            type === "success" ? "fa-check-circle" : "fa-circle-exclamation"
        }"></i> <span>${msg}</span>`;
        container.appendChild(toast);
        setTimeout(() => {
            toast.style.opacity = "0";
            setTimeout(() => toast.remove(), 300);
        }, 3000);
    },
};

document.addEventListener("DOMContentLoaded", () => app.init());
