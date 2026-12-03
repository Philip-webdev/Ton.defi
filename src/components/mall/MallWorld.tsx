import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronRight,
  Clock,
  Compass,
  Info,
  Layers,
  MapPin,
  Maximize2,
  Minus,
  Plus,
  RotateCw,
  ScanEye,
  ShoppingBag,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  BRANDS,
  CATEGORIES,
  MALL_ORDER,
  PRODUCT_BY_ID,
  emptyCart,
  type BasketLine,
  type CartState,
  type MallId,
  type Product,
} from "./catalog";
import { MallEngine, type InteriorView } from "./engine";
import "./mall.css";

const STORAGE_KEY = "nekstpei_mall_baskets_v1";

function loadCart(): CartState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyCart();
    const parsed = JSON.parse(raw) as Partial<CartState>;
    const next = emptyCart();
    for (const id of MALL_ORDER) {
      const lines = Array.isArray(parsed[id]) ? parsed[id] : [];
      next[id] = lines.filter(
        (line): line is BasketLine =>
          Boolean(line) &&
          typeof line.productId === "string" &&
          Boolean(PRODUCT_BY_ID[line.productId]) &&
          typeof line.qty === "number" &&
          line.qty > 0
      );
    }
    return next;
  } catch {
    return emptyCart();
  }
}

const VIEWS: Array<{ id: InteriorView; label: string; icon: React.ReactNode }> = [
  { id: "entrance", label: "Entrance", icon: <Compass size={14} /> },
  { id: "aisle", label: "Aisle", icon: <Layers size={14} /> },
  { id: "shelf", label: "Shelf", icon: <ScanEye size={14} /> },
  { id: "checkout", label: "Checkout", icon: <ShoppingBag size={14} /> },
  { id: "top", label: "Top view", icon: <ArrowUpRight size={14} /> },
];

export default function MallWorld() {
  const navigate = useNavigate();
  const location = useLocation();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MallEngine | null>(null);
  const enterTimer = useRef<number | null>(null);

  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mall, setMall] = useState<MallId | null>(null);
  const [selected, setSelected] = useState<Product | null>(null);
  const [hovered, setHovered] = useState<Product | null>(null);
  const [cart, setCart] = useState<CartState>(loadCart);
  const [cartOpen, setCartOpen] = useState(false);
  const [entering, setEntering] = useState<MallId | null>(null);
  const [autoRotate, setAutoRotate] = useState(true);
  const [activeView, setActiveView] = useState<InteriorView | "overview">("overview");
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const brand = mall ? BRANDS[mall] : null;
  const lines = useMemo(() => (mall ? cart[mall] ?? [] : []), [cart, mall]);
  const cartCount = lines.reduce((sum, line) => sum + line.qty, 0);

  useEffect(() => {
    if (!hostRef.current || engineRef.current) return;
    try {
      const engine = new MallEngine(hostRef.current, {
        onReady: () => setReady(true),
        onMallChange: (id) => {
          setMall(id);
          setSelected(null);
          setCartOpen(false);
          setActiveCategory(null);
          setActiveView("overview");
          setAutoRotate(id === null);
        },
        onSelectProduct: (product) => {
          setSelected(product);
        },
        onHoverProduct: (product) => setHovered(product),
      });
      engineRef.current = engine;

      // Deep-link support: /#/malls?mall=bokku opens that world directly.
      const params = new URLSearchParams(location.search);
      const requested = params.get("mall");
      if (requested && requested in BRANDS) {
        const id = requested as MallId;
        setEntering(id);
        enterTimer.current = window.setTimeout(() => {
          engine.enterMall(id);
          setEntering(null);
          const requestedView = params.get("view") as InteriorView | null;
          const requestedProduct = params.get("product");
          window.setTimeout(() => {
            if (
              requestedView &&
              ["entrance", "aisle", "shelf", "checkout", "top"].includes(
                requestedView
              )
            ) {
              engine.setView(requestedView);
              setActiveView(requestedView);
            }
            if (requestedProduct) engine.focusProduct(requestedProduct);
          }, 420);
        }, 360);
      }
    } catch (err) {
      console.error("[MallWorld] WebGL initialisation failed", err);
      setError(
        "This device could not start the 3D world. Try a browser with WebGL enabled, or open the mall on a newer phone."
      );
      setReady(true);
    }

    return () => {
      if (enterTimer.current) window.clearTimeout(enterTimer.current);
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
    } catch {
      // Storage can be unavailable in private mode — baskets just won't persist.
    }
  }, [cart]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const openMall = (id: MallId) => {
    if (entering) return;
    setEntering(id);
    setSelected(null);
    setCartOpen(false);
    if (enterTimer.current) window.clearTimeout(enterTimer.current);
    enterTimer.current = window.setTimeout(() => {
      engineRef.current?.enterMall(id);
      setEntering(null);
    }, 360);
  };

  const goDistrict = () => {
    engineRef.current?.showDistrict();
    setSelected(null);
    setCartOpen(false);
    setHovered(null);
  };

  const goBack = () => {
    if (mall) goDistrict();
    else navigate("/home");
  };

  const addToBasket = (product: Product) => {
    if (!mall) return;
    setCart((prev) => {
      const current = prev[mall] ?? [];
      const found = current.find((line) => line.productId === product.id);
      const nextLines = found
        ? current.map((line) =>
            line.productId === product.id ? { ...line, qty: line.qty + 1 } : line
          )
        : [...current, { productId: product.id, qty: 1 }];
      return { ...prev, [mall]: nextLines };
    });
    setToast(`${product.shortName} added to your basket`);
  };

  const updateQty = (productId: string, delta: number) => {
    if (!mall) return;
    setCart((prev) => {
      const current = prev[mall] ?? [];
      const nextLines = current
        .map((line) =>
          line.productId === productId
            ? { ...line, qty: Math.max(0, line.qty + delta) }
            : line
        )
        .filter((line) => line.qty > 0);
      return { ...prev, [mall]: nextLines };
    });
  };

  const removeLine = (productId: string) => {
    if (!mall) return;
    setCart((prev) => ({
      ...prev,
      [mall]: (prev[mall] ?? []).filter((line) => line.productId !== productId),
    }));
  };

  const clearBasket = () => {
    if (!mall) return;
    setCart((prev) => ({ ...prev, [mall]: [] }));
    setToast("Basket cleared");
  };

  const focusCategory = (category: string) => {
    setActiveCategory(category);
    setSelected(null);
    engineRef.current?.focusCategory(category);
  };

  const applyView = (view: InteriorView) => {
    setActiveView(view);
    setSelected(null);
    engineRef.current?.setView(view);
  };

  const overview = () => {
    setActiveView("overview");
    setSelected(null);
    engineRef.current?.showOverview();
  };

  const toggleRotate = () => {
    const next = !autoRotate;
    setAutoRotate(next);
    engineRef.current?.setAutoRotate(next);
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await rootRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen isn't available in every embedded browser; ignore.
    }
  };

  const rootStyle = {
    "--mw-brand": brand?.primary ?? "#F26B21",
    "--mw-accent": brand?.accent ?? "#FFC145",
    "--mw-deep": brand?.secondary ?? "#2A1810",
  } as React.CSSProperties;

  return (
    <div
      ref={rootRef}
      className={`mw-root${mall ? " mw-in-mall" : ""}${selected ? " mw-has-product" : ""}`}
      style={rootStyle}
    >
      <div ref={hostRef} className="mw-canvas" aria-hidden="true" />
      <div className="mw-vignette" aria-hidden="true" />
      <div className="mw-grain" aria-hidden="true" />

      {/* ── Header ───────────────────────────────────────────── */}
      <header className="mw-header">
        <button className="mw-icon-btn mw-back" onClick={goBack} aria-label={mall ? "Back to mall district" : "Back to home"}>
          <ArrowLeft size={18} />
        </button>

        <div className="mw-brandline">
          <span className="mw-brand-name">
            {brand ? brand.name : "Mall District"}
          </span>
        </div>

        <div className="mw-header-actions">
          {mall && (
            <button
              className={`mw-icon-btn${autoRotate ? " is-on" : ""}`}
              onClick={toggleRotate}
              aria-label={autoRotate ? "Stop auto orbit" : "Start auto orbit"}
              title={autoRotate ? "Stop auto orbit" : "Auto orbit"}
            >
              <RotateCw size={17} className={autoRotate ? "mw-spin" : ""} />
            </button>
          )}
          <button className="mw-icon-btn" onClick={toggleFullscreen} aria-label="Toggle fullscreen">
            <Maximize2 size={17} />
          </button>
          {mall && (
            <button
              className="mw-cart-btn"
              onClick={() => setCartOpen(true)}
              aria-label={`Open basket, ${cartCount} items`}
            >
              <ShoppingBag size={17} />
              <span className="mw-cart-label">Basket</span>
              {cartCount > 0 && <span className="mw-cart-count">{cartCount}</span>}
            </button>
          )}
        </div>
      </header>

      {/* ── District selector ────────────────────────────────── */}
      {!mall && !error && (
        <>
          <section className="mw-hero">
            <h1>
              Pick a mall.
              <br />
              <em>Step inside.</em>
            </h1>
            <div className="mw-hero-notes">
              <span>
                <Compass size={14} /> Drag to look around
              </span>
              <span>
                <ZoomIn size={14} /> Scroll or pinch to move closer
              </span>
              <span>
                <ScanEye size={14} /> Tap any product to inspect
              </span>
            </div>
          </section>

          <section className="mw-mall-strip" aria-label="Choose a mall">
            {MALL_ORDER.map((id) => {
              const item = BRANDS[id];
              return (
                <button
                  key={id}
                  className="mw-mall-card"
                  style={
                    {
                      "--card-brand": item.primary,
                      "--card-deep": item.secondary,
                      "--card-accent": item.accent,
                    } as React.CSSProperties
                  }
                  onClick={() => openMall(id)}
                >
                  <div className="mw-card-top">
                    <span className="mw-card-logo">
                      <span className="mw-card-glyph">{item.glyph}</span>
                      <img
                        src={item.logo}
                        alt={`${item.name} logo`}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.display = "none";
                        }}
                      />
                    </span>
                    <span className="mw-card-enter">
                      Enter <ArrowUpRight size={14} />
                    </span>
                  </div>
                  <div className="mw-card-name">{item.name}</div>
                  <div className="mw-card-tag">{item.tagline}</div>
                  <div className="mw-card-meta">
                    <span>
                      <MapPin size={11} /> {item.location}
                    </span>
                    <span>
                      <Clock size={11} /> {item.hours}
                    </span>
                  </div>
                  <div className="mw-card-feats">
                    {item.features.slice(0, 2).map((feature) => (
                      <span key={feature}>
                        <Check size={10} /> {feature}
                      </span>
                    ))}
                  </div>
                  <span className="mw-card-glow" aria-hidden="true" />
                </button>
              );
            })}
          </section>
        </>
      )}

      {/* ── Interior HUD ─────────────────────────────────────── */}
      {mall && !error && (
        <>
          <div className="mw-mall-head">
            <span className="mw-mall-chip">
              <span className="mw-live-dot" /> LIVE 3D
            </span>
            <h2>{brand?.tagline}</h2>
            <p>
              {brand?.location} · Open {brand?.hours}
            </p>
          </div>

          <div className="mw-viewbar" role="toolbar" aria-label="Camera views">
            <button
              className={`mw-view-btn${activeView === "overview" ? " is-active" : ""}`}
              onClick={overview}
            >
              <Compass size={14} /> Overview
            </button>
            {VIEWS.map((view) => (
              <button
                key={view.id}
                className={`mw-view-btn${activeView === view.id ? " is-active" : ""}`}
                onClick={() => applyView(view.id)}
              >
                {view.icon} {view.label}
              </button>
            ))}
            <span className="mw-view-sep" />
            <button
              className="mw-view-btn mw-square"
              onClick={() => engineRef.current?.zoomBy(0.78)}
              aria-label="Move closer"
            >
              <ZoomIn size={15} />
            </button>
            <button
              className="mw-view-btn mw-square"
              onClick={() => engineRef.current?.zoomBy(1.28)}
              aria-label="Move farther"
            >
              <ZoomOut size={15} />
            </button>
          </div>

          <div className="mw-aisles" aria-label="Jump to an aisle">
            <span className="mw-aisles-label">SHELVES</span>
            {CATEGORIES.map((category) => (
              <button
                key={category.id}
                className={`mw-aisle-chip${activeCategory === category.id ? " is-active" : ""}`}
                onClick={() => focusCategory(category.id)}
              >
                <span style={{ background: category.color }} />
                {category.name}
              </button>
            ))}
          </div>

          <div className="mw-hint">
            <span>Drag to orbit</span>
            <i />
            <span>Scroll / pinch to move closer</span>
            <i />
            <span>Tap a product to inspect</span>
          </div>

          {hovered && !selected && (
            <div className="mw-hover-chip">
              <span style={{ background: hovered.color }} />
              {hovered.name}
              <ChevronRight size={12} />
            </div>
          )}
        </>
      )}

      {/* ── Product inspector ────────────────────────────────── */}
      {selected && mall && (
        <aside className="mw-product" aria-label="Selected product">
          <button
            className="mw-product-close"
            onClick={() => setSelected(null)}
            aria-label="Close product"
          >
            <X size={16} />
          </button>
          <div
            className="mw-product-swatch"
            style={{
              background: `linear-gradient(135deg, ${selected.color}, ${selected.accent})`,
            }}
          >
            <span>{selected.shortName.slice(0, 2).toUpperCase()}</span>
          </div>
          <div className="mw-product-body">
            <div className="mw-product-cat" style={{ color: selected.accent }}>
              {selected.categoryName}
            </div>
            <h3>{selected.name}</h3>
            <div className="mw-product-meta">
              {selected.unit} · {brand?.name}
            </div>
            <p>{selected.description}</p>
            <div className="mw-price-note">
              <Info size={13} />
              <span>Price coming soon</span>
              <em>Your pick is saved now</em>
            </div>
            <div className="mw-product-actions">
              <button className="mw-primary" onClick={() => addToBasket(selected)}>
                <Plus size={15} /> Add to basket
              </button>
              <button
                className="mw-secondary"
                onClick={() => engineRef.current?.focusProduct(selected.id)}
              >
                <ScanEye size={15} /> Move closer
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* ── Basket drawer ────────────────────────────────────── */}
      {cartOpen && mall && (
        <>
          <div className="mw-scrim" onClick={() => setCartOpen(false)} />
          <aside className="mw-drawer" aria-label="Basket">
            <div className="mw-drawer-head">
              <div>
                <span>YOUR BASKET</span>
                <h3>{brand?.name}</h3>
              </div>
              <button
                className="mw-icon-btn"
                onClick={() => setCartOpen(false)}
                aria-label="Close basket"
              >
                <X size={17} />
              </button>
            </div>

            {lines.length === 0 ? (
              <div className="mw-empty">
                <div className="mw-empty-icon">
                  <ShoppingBag size={26} />
                </div>
                <h4>Your basket is empty</h4>
                <p>Walk an aisle and tap any product to start your pick.</p>
                <button className="mw-secondary" onClick={() => setCartOpen(false)}>
                  Keep exploring
                </button>
              </div>
            ) : (
              <>
                <div className="mw-lines">
                  {lines.map((line) => {
                    const product = PRODUCT_BY_ID[line.productId];
                    if (!product) return null;
                    return (
                      <div className="mw-line" key={line.productId}>
                        <div
                          className="mw-line-thumb"
                          style={{
                            background: `linear-gradient(135deg, ${product.color}, ${product.accent})`,
                          }}
                        >
                          {product.shortName.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="mw-line-info">
                          <strong>{product.name}</strong>
                          <span>{product.unit} · Price coming soon</span>
                          <div className="mw-qty">
                            <button
                              onClick={() => updateQty(product.id, -1)}
                              aria-label={`Remove one ${product.name}`}
                            >
                              <Minus size={12} />
                            </button>
                            <b>{line.qty}</b>
                            <button
                              onClick={() => updateQty(product.id, 1)}
                              aria-label={`Add one ${product.name}`}
                            >
                              <Plus size={12} />
                            </button>
                          </div>
                        </div>
                        <button
                          className="mw-line-remove"
                          onClick={() => removeLine(product.id)}
                          aria-label={`Remove ${product.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="mw-drawer-foot">
                  <div className="mw-total">
                    <span>{cartCount} item{cartCount === 1 ? "" : "s"} picked</span>
                    <b>₦ — —</b>
                  </div>
                  <p className="mw-price-copy">
                    Prices are being finalised for this mall. Your basket is
                    saved on this device, ready for checkout when pricing goes live.
                  </p>
                  <button className="mw-primary" disabled>
                    Checkout — coming soon
                  </button>
                  <button className="mw-clear" onClick={clearBasket}>
                    Clear basket
                  </button>
                </div>
              </>
            )}
          </aside>
        </>
      )}

      {/* ── Loading / entry transition ────────────────────────── */}
      {(!ready || entering) && !error && (
        <div className="mw-loader">
          <div className="mw-loader-orbit">
            <span />
            <span />
            <span />
          </div>
          <div className="mw-loader-brand">{entering ? BRANDS[entering].name : "NEXTPLATE"}</div>
          <p>
            {entering
              ? `Opening the ${BRANDS[entering].name} doors…`
              : "Preparing the food district…"}
          </p>
        </div>
      )}

      {error && (
        <div className="mw-error">
          <div className="mw-error-card">
            <span className="mw-kicker">
              <Info size={13} /> 3D UNAVAILABLE
            </span>
            <h2>The mall world could not load.</h2>
            <p>{error}</p>
            <button className="mw-primary" onClick={() => navigate("/home")}>
              Back to home
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div className="mw-toast">
          <Check size={14} /> {toast}
        </div>
      )}
    </div>
  );
}
