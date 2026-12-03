// ─── NextPlate 3D Mall World — shared world data ──────────────────
// Everything here is presentational. Prices are intentionally omitted.

export type MallId = "bokku" | "justrite" | "foodco" | "afive";

export type MallStyle = "warm" | "bright" | "fresh" | "luxe";

export type ProductShape =
  | "box"
  | "bag"
  | "can"
  | "bottle"
  | "produce"
  | "jar";

export interface MallBrand {
  id: MallId;
  name: string;
  short: string;
  tagline: string;
  description: string;
  location: string;
  hours: string;
  style: MallStyle;
  /** Brand colours (CSS hex, consumed by both DOM + Three). */
  primary: string;
  secondary: string;
  accent: string;
  /** Interior palette. */
  floor: string;
  shelf: string;
  wall: string;
  ceiling: string;
  /** Atmosphere. */
  skyTop: string;
  skyBottom: string;
  fog: string;
  sun: string;
  /** Small badge used on the selector cards. */
  glyph: string;
  /** Public path to the real brand logo (HUD + 3D signage). */
  logo: string;
  features: string[];
}

/** Resolve a file in `public/mall` against Vite's deployment base. */
export const mallAsset = (path: string) =>
  `${import.meta.env.BASE_URL}mall/${path}`;

export interface Category {
  id: string;
  name: string;
  color: string;
}

export interface Product {
  id: string;
  name: string;
  shortName: string;
  category: string;
  categoryName: string;
  shape: ProductShape;
  unit: string;
  /** Packaging / produce colour. */
  color: string;
  accent: string;
  /** Label text colour. */
  ink: string;
  description: string;
}

export const BRANDS: Record<MallId, MallBrand> = {
  bokku: {
    id: "bokku",
    name: "Bokku!",
    short: "B!",
    tagline: "Hard discount. Big value.",
    description:
      "Nigeria's hard-discount grocery chain — sunshine-yellow aisles, blue price rails and bulk value on every shelf.",
    location: "Wuse II, Abuja",
    hours: "8:00 — 21:00",
    style: "warm",
    primary: "#FFD21E",
    secondary: "#123B8F",
    accent: "#FFB703",
    floor: "#E7D8B7",
    shelf: "#2C4E9E",
    wall: "#FFF6D8",
    ceiling: "#FFFDF2",
    skyTop: "#FFD36E",
    skyBottom: "#FFF2CC",
    fog: "#F6DFAE",
    sun: "#FFE3A3",
    glyph: "B!",
    logo: mallAsset("brands/bokku.png"),
    features: ["Hard-discount value", "Bulk staples", "Everyday essentials"],
  },
  justrite: {
    id: "justrite",
    name: "Justrite",
    short: "JR",
    tagline: "Your one-stop retail destination.",
    description:
      "Southwest Nigeria's neighbourhood supermarket since 2000 — wide family aisles, 30+ stores and everyday low prices.",
    location: "Lekki Phase 1, Lagos",
    hours: "7:00 — 22:00",
    style: "bright",
    primary: "#E1251B",
    secondary: "#1B1464",
    accent: "#FFE000",
    floor: "#EDEFF4",
    shelf: "#F4F6FA",
    wall: "#FFFFFF",
    ceiling: "#FFFFFF",
    skyTop: "#7DB2FF",
    skyBottom: "#E4F0FF",
    fog: "#DCEAFF",
    sun: "#FFFFFF",
    glyph: "JR",
    logo: mallAsset("brands/justrite.png"),
    features: ["30+ stores", "Everyday low prices", "Family one-stop shop"],
  },
  foodco: {
    id: "foodco",
    name: "FoodCo",
    short: "FC",
    tagline: "Fresh food, closer to home.",
    description:
      "A Nigerian food retailer since 1982 — fresh produce, greenhouse light and 22+ neighbourhood stores across the southwest.",
    location: "Bodija, Ibadan",
    hours: "7:30 — 21:00",
    style: "fresh",
    primary: "#009444",
    secondary: "#005A2B",
    accent: "#FFC72C",
    floor: "#DDE5D6",
    shelf: "#C9A87C",
    wall: "#F3F1E7",
    ceiling: "#F8F7F0",
    skyTop: "#9BD8A8",
    skyBottom: "#EAF7E8",
    fog: "#D6EBD6",
    sun: "#FFF6D8",
    glyph: "FC",
    logo: mallAsset("brands/foodco.jpg"),
    features: ["Fresh produce", "22+ stores", "Since 1982"],
  },
  afive: {
    id: "afive",
    name: "A-Five",
    short: "A5",
    tagline: "Groceries made simple.",
    description:
      "A modern Nigerian online grocery with 10,000+ products and 60-minute delivery, rebuilt as a violet-lit after-hours food hall.",
    location: "Victoria Island, Lagos",
    hours: "24/7 online",
    style: "luxe",
    primary: "#7C0EFF",
    secondary: "#120726",
    accent: "#C7B3FF",
    floor: "#17161B",
    shelf: "#201F26",
    wall: "#111116",
    ceiling: "#0E0E12",
    skyTop: "#1A0B2E",
    skyBottom: "#4B2A6E",
    fog: "#2A1A3A",
    sun: "#C9B7FF",
    glyph: "A5",
    logo: mallAsset("brands/afive.svg"),
    features: ["10,000+ products", "60-minute delivery", "Online-first"],
  },
};

export const MALL_ORDER: MallId[] = ["bokku", "justrite", "foodco", "afive"];

export const CATEGORIES: Category[] = [
  { id: "grains", name: "Grains & Staples", color: "#D8A657" },
  { id: "fresh", name: "Fresh Produce", color: "#4C9A5B" },
  { id: "protein", name: "Protein", color: "#C45C4A" },
  { id: "dairy", name: "Dairy & Eggs", color: "#6B8FC4" },
  { id: "drinks", name: "Drinks", color: "#3E9BC4" },
  { id: "snacks", name: "Snacks", color: "#D98A3B" },
  { id: "cooking", name: "Cooking", color: "#B07A3F" },
  { id: "baby", name: "Baby & Home", color: "#A06BA8" },
];

export const CATEGORY_BY_ID = Object.fromEntries(
  CATEGORIES.map((c) => [c.id, c])
) as Record<string, Category>;

const p = (
  id: string,
  name: string,
  shortName: string,
  category: string,
  shape: ProductShape,
  unit: string,
  color: string,
  accent: string,
  ink: string,
  description: string
): Product => ({
  id,
  name,
  shortName,
  category,
  categoryName: CATEGORY_BY_ID[category]?.name ?? category,
  shape,
  unit,
  color,
  accent,
  ink,
  description,
});

export const PRODUCTS: Product[] = [
  // Grains & staples
  p("rice-5kg", "Aso Rock Premium Rice", "Premium Rice", "grains", "bag", "5 kg", "#F0E3C2", "#B07A2A", "#4A3218", "Long-grain rice, cleaned and stone-free."),
  p("semovita", "Golden Semovita", "Semovita", "grains", "bag", "1 kg", "#F6E7A8", "#D5A623", "#5A4413", "Smooth semolina for swallow and porridge."),
  p("flour-2kg", "Baker's Wheat Flour", "Wheat Flour", "grains", "bag", "2 kg", "#F4EFE4", "#9A7B4F", "#443626", "All-purpose flour for bread, cakes and pastries."),
  p("spaghetti", "Sunrise Spaghetti", "Spaghetti", "grains", "box", "500 g", "#2C62B8", "#F3C846", "#FFFFFF", "Durum wheat pasta with a firm bite."),

  // Fresh produce
  p("tomatoes", "Vine Tomatoes", "Tomatoes", "fresh", "produce", "1 kg", "#D94A3A", "#7E2A1E", "#FFFFFF", "Deep-red tomatoes picked at the vine."),
  p("peppers", "Bell Pepper Mix", "Bell Peppers", "fresh", "produce", "500 g", "#E8A62B", "#B7472A", "#3A2410", "Red, yellow and green peppers, crisp and sweet."),
  p("spinach", "Baby Spinach", "Spinach", "fresh", "produce", "250 g", "#3E8C47", "#245C2C", "#FFFFFF", "Tender leaves, washed and ready to cook."),
  p("bananas", "Sweet Bananas", "Bananas", "fresh", "produce", "1 bunch", "#E8C33B", "#8A6A17", "#3D3210", "Naturally ripened, perfect for breakfast."),

  // Protein
  p("chicken", "Farm Chicken Drumsticks", "Chicken", "protein", "box", "1 kg", "#C96A55", "#7C3227", "#FFFFFF", "Fresh drumsticks, trimmed and packed."),
  p("fish", "Croaker Fish", "Croaker Fish", "protein", "box", "1 kg", "#7FA9C4", "#2F5C78", "#FFFFFF", "Whole croaker, cleaned and chilled."),
  p("eggs", "Free-Range Eggs", "Eggs", "protein", "box", "12 pcs", "#E9D9B4", "#B98C42", "#5A4219", "Large brown eggs from free-range hens."),
  p("beef", "Lean Beef Cuts", "Beef", "protein", "box", "1 kg", "#A8443C", "#6A1F1B", "#FFFFFF", "Hand-cut beef, trimmed for stews and grills."),

  // Dairy
  p("peak-milk", "Peak Milk Powder", "Peak Milk", "dairy", "can", "400 g", "#2E6BB8", "#F2C94C", "#FFFFFF", "Full-cream instant milk powder."),
  p("yogurt", "Creamy Greek Yogurt", "Greek Yogurt", "dairy", "jar", "500 g", "#F5F1E8", "#7C9CC4", "#2D3A4A", "Thick, unsweetened yogurt with live cultures."),
  p("butter", "Golden Butter", "Butter", "dairy", "box", "250 g", "#F0D27C", "#B98A2E", "#4C3A16", "Creamy salted butter in foil."),
  p("cheese", "Cheddar Slices", "Cheddar", "dairy", "box", "200 g", "#E8B84B", "#C7782E", "#4A2E11", "Mature cheddar, sliced for sandwiches."),

  // Drinks
  p("water", "Spring Water", "Water", "drinks", "bottle", "1.5 L", "#BFE3F2", "#3B93B8", "#1E4A5E", "Still natural spring water."),
  p("zobo", "Hibiscus Zobo", "Zobo", "drinks", "bottle", "750 ml", "#9B2D3C", "#E2B04A", "#FFFFFF", "Spiced hibiscus drink, brewed in small batches."),
  p("juice", "Orange Juice", "Orange Juice", "drinks", "bottle", "1 L", "#F29B2E", "#C85E12", "#FFFFFF", "Cold-pressed oranges, no added sugar."),
  p("malt", "Golden Malt", "Malt", "drinks", "can", "330 ml", "#B8862C", "#6B4A12", "#FFF6DC", "Rich non-alcoholic malt drink."),

  // Snacks
  p("chinchin", "Crunchy Chin Chin", "Chin Chin", "snacks", "bag", "250 g", "#E8A43B", "#A85B1B", "#4A2A0C", "Sweet fried dough bites with nutmeg."),
  p("plantain-chips", "Plantain Chips", "Plantain Chips", "snacks", "bag", "150 g", "#E7C64A", "#A8841A", "#42350D", "Thin, salted plantain crisps."),
  p("biscuits", "Digestive Biscuits", "Biscuits", "snacks", "box", "400 g", "#D9A65C", "#8B5E2B", "#FFFFFF", "Wholesome wheat biscuits for tea."),
  p("peanuts", "Roasted Peanuts", "Peanuts", "snacks", "bag", "200 g", "#C98A4B", "#7E4B1F", "#FFFFFF", "Dry-roasted peanuts with a pinch of salt."),

  // Cooking
  p("palm-oil", "Red Palm Oil", "Palm Oil", "cooking", "bottle", "1 L", "#C4451E", "#7A2410", "#FFF3DF", "Unrefined red palm oil for soups and stews."),
  p("veg-oil", "Sunflower Oil", "Sunflower Oil", "cooking", "bottle", "1 L", "#F2D25C", "#B79016", "#4A3B0E", "Light, neutral oil for frying and baking."),
  p("tomato-paste", "Tomato Paste", "Tomato Paste", "cooking", "can", "400 g", "#C63A2B", "#7C1F16", "#FFFFFF", "Double-concentrated tomato paste."),
  p("curry", "Curry Spice Blend", "Curry Spice", "cooking", "jar", "100 g", "#D8A53B", "#8C5E1C", "#3E2A0C", "Toasted spices, ground and blended."),

  // Baby & home
  p("baby-cereal", "Baby Cereal", "Baby Cereal", "baby", "box", "400 g", "#F0C9A0", "#B57A48", "#4A2E1A", "Iron-fortified cereal for growing babies."),
  p("diapers", "Comfort Diapers", "Diapers", "baby", "bag", "30 pcs", "#9CC7E8", "#4A7BA6", "#16364E", "Soft, absorbent diapers for day and night."),
  p("wipes", "Baby Wipes", "Baby Wipes", "baby", "box", "80 pcs", "#E7DDF2", "#9C7CB8", "#3E2E4A", "Fragrance-free wipes for sensitive skin."),
  p("puree", "Fruit Puree", "Fruit Puree", "baby", "jar", "120 g", "#E89A4A", "#B45C1C", "#FFF5E8", "Apple and mango puree, no added sugar."),
];

export const PRODUCT_BY_ID = Object.fromEntries(
  PRODUCTS.map((product) => [product.id, product])
) as Record<string, Product>;

export type BasketLine = { productId: string; qty: number };

export type CartState = Record<MallId, BasketLine[]>;

export function emptyCart(): CartState {
  return { bokku: [], justrite: [], foodco: [], afive: [] };
}
