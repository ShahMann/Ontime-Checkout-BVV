/**
 * Product price match request
 * -----------------------------------------------------------------------------
 * Opens the price match popup on the PDP, validates the form and posts it to the
 * Ontime middleware: POST {PUBLIC_API_URL}/api/v1/price-match-request
 * (through theme.fetch.request in theme.js, which adds the front-api token).
 * The middleware saves the request and emails it to the team.
 *
 * Markup: snippets/product-price-match.liquid
 */
if (!customElements.get("price-match-request")) {
  const OPEN_CLASS = "price-match-is-open";
  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PHONE_CHARS_REGEX = /^[+\d\s()-]+$/;

  // error_key returned by the middleware -> key in config.messages
  const ERROR_KEY_MESSAGES = {
    DUPLICATE_REQUEST: "duplicate",
    RATE_LIMITED: "rateLimited",
  };

  class PriceMatchRequest extends HTMLElement {
    connectedCallback() {
      if (this.initialized) return;

      const configElement = this.querySelector("[data-price-match-config]");
      if (!configElement) return;

      try {
        this.config = JSON.parse(configElement.textContent);
      } catch (error) {
        console.error("[price-match] Invalid config JSON", error);
        return;
      }

      this.initialized = true;
      this.messages = this.config.messages || {};
      this.dialog = this.querySelector("[data-price-match-dialog]");
      this.form = this.querySelector("[data-price-match-form]");
      this.status = this.querySelector("[data-price-match-status]");
      this.submitButton = this.querySelector("[data-price-match-submit]");
      this.submitLabel = this.querySelector("[data-price-match-submit-label]");
      this.success = this.querySelector("[data-price-match-success]");
      this.defaultSubmitLabel = this.submitLabel.textContent;

      this.variant = this.findVariant(this.config.selectedVariantId) || this.config.variants[0];

      this.onVariantChange = this.onVariantChange.bind(this);

      this.querySelector("[data-price-match-open]").addEventListener("click", () => this.open());
      this.querySelectorAll("[data-price-match-close]").forEach((button) =>
        button.addEventListener("click", () => this.close())
      );
      // The dialog has no padding, so a click whose target is the dialog itself is a click on the backdrop.
      this.dialog.addEventListener("click", (event) => {
        if (event.target === this.dialog) this.close();
      });
      this.dialog.addEventListener("close", () => this.onClosed());
      this.form.addEventListener("submit", (event) => this.onSubmit(event));
      this.form.addEventListener("input", (event) => this.clearFieldError(event.target));
      this.form.addEventListener("change", (event) => this.clearFieldError(event.target));

      // Dispatched by the theme's product JS every time the selected variant changes.
      document.addEventListener("product:variant:change", this.onVariantChange);
    }

    disconnectedCallback() {
      document.removeEventListener("product:variant:change", this.onVariantChange);
      document.documentElement.classList.remove(OPEN_CLASS);
    }

    findVariant(variantId) {
      return this.config.variants.find((variant) => String(variant.id) === String(variantId));
    }

    onVariantChange(event) {
      // The same event fires for quick view and other product forms on the page, so ignore variants of other products.
      const variant = this.findVariant(event.detail);
      if (!variant) return;

      this.variant = variant;
      this.renderVariant();
    }

    renderVariant() {
      const { variant } = this;
      const image = this.querySelector("[data-price-match-image]");
      const variantTitle = this.querySelector("[data-price-match-variant-title]");
      const skuWrapper = this.querySelector("[data-price-match-sku-wrapper]");

      if (image) {
        if (variant.image) image.src = variant.image;
        image.hidden = !variant.image;
      }

      if (variantTitle) {
        variantTitle.textContent = variant.title;
        variantTitle.hidden = this.config.hasOnlyDefaultVariant;
      }

      if (skuWrapper) {
        this.querySelector("[data-price-match-sku]").textContent = variant.sku || "";
        skuWrapper.hidden = !variant.sku;
      }

      this.querySelector("[data-price-match-price]").textContent = variant.priceFormatted;
    }

    open() {
      this.renderVariant();
      this.form.hidden = false;
      this.success.hidden = true;
      this.hideStatus();
      document.documentElement.classList.add(OPEN_CLASS);
      this.dialog.showModal();
    }

    close() {
      if (this.dialog.open) this.dialog.close();
    }

    onClosed() {
      document.documentElement.classList.remove(OPEN_CLASS);

      // After a successful request start the next one from a clean form (keeps the prefilled customer details).
      if (!this.success.hidden) {
        this.form.reset();
        this.form.hidden = false;
        this.success.hidden = true;
      }
    }

    getValues() {
      const formData = new FormData(this.form);
      const value = (name) => String(formData.get(name) || "").trim();

      return {
        customer_name: value("customer_name"),
        customer_email: value("customer_email"),
        customer_phone: value("customer_phone"),
        competitor_name: value("competitor_name"),
        competitor_price: value("competitor_price"),
        competitor_url: value("competitor_url"),
        message: value("message"),
        consent: formData.get("consent") === "true",
        website: value("website"),
      };
    }

    normalizeUrl(url) {
      if (!url) return "";
      const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;

      try {
        const parsed = new URL(withScheme);
        if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname.includes(".")) return null;
        return parsed.href;
      } catch (error) {
        return null;
      }
    }

    validate(values) {
      const errors = {};
      const required = this.messages.required;

      if (values.customer_name.length < 2) errors.customer_name = required;

      if (!values.customer_email) errors.customer_email = required;
      else if (!EMAIL_REGEX.test(values.customer_email)) errors.customer_email = this.messages.email;

      const phoneDigits = values.customer_phone.replace(/\D/g, "");
      if (!values.customer_phone) errors.customer_phone = required;
      else if (!PHONE_CHARS_REGEX.test(values.customer_phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
        errors.customer_phone = this.messages.phone;
      }

      if (values.competitor_name.length < 2) errors.competitor_name = required;

      const competitorPrice = Number(values.competitor_price);
      if (!values.competitor_price) errors.competitor_price = required;
      else if (!Number.isFinite(competitorPrice) || competitorPrice <= 0) errors.competitor_price = this.messages.price;
      else if (competitorPrice >= Number(this.variant.price)) errors.competitor_price = this.messages.priceNotLower;

      if (values.competitor_url && this.normalizeUrl(values.competitor_url) === null) {
        errors.competitor_url = this.messages.url;
      }

      if (!values.consent) errors.consent = this.messages.consent;

      return errors;
    }

    showErrors(errors) {
      let firstInvalid = null;

      Object.entries(errors).forEach(([name, message]) => {
        const input = this.form.elements[name];
        if (!input) return;

        const error = document.getElementById(`${input.id}-error`);
        input.setAttribute("aria-invalid", "true");
        if (error) {
          error.textContent = message;
          error.hidden = false;
        }
        if (!firstInvalid) firstInvalid = input;
      });

      if (firstInvalid) firstInvalid.focus();
    }

    clearFieldError(input) {
      if (!input || !input.id || input.getAttribute("aria-invalid") !== "true") return;

      input.removeAttribute("aria-invalid");
      const error = document.getElementById(`${input.id}-error`);
      if (error) {
        error.textContent = "";
        error.hidden = true;
      }
    }

    clearErrors() {
      Array.from(this.form.elements).forEach((element) => this.clearFieldError(element));
    }

    showStatus(message) {
      this.status.textContent = message;
      this.status.hidden = false;
    }

    hideStatus() {
      this.status.textContent = "";
      this.status.hidden = true;
    }

    setSubmitting(isSubmitting) {
      this.submitting = isSubmitting;
      this.submitButton.disabled = isSubmitting;
      this.submitButton.setAttribute("aria-busy", String(isSubmitting));
      this.submitLabel.textContent = isSubmitting ? this.messages.sending : this.defaultSubmitLabel;
    }

    buildPayload(values) {
      const { config, variant } = this;
      const store = window.theme && window.theme.store ? window.theme.store.get() : "";

      return {
        store_name: store || "",
        device_type: "web",
        locale: config.locale || "",
        customer_id: config.customerId ? String(config.customerId) : "",
        customer_name: values.customer_name,
        customer_email: values.customer_email,
        customer_phone: values.customer_phone,
        product_id: String(config.productId),
        variant_id: String(variant.id),
        product_title: config.productTitle,
        variant_title: config.hasOnlyDefaultVariant ? "" : variant.title,
        sku: variant.sku || "",
        vendor: config.vendor || "",
        product_url: `${config.productUrl}?variant=${variant.id}`,
        product_image: variant.image || "",
        current_price: Number(variant.price),
        current_price_formatted: variant.priceFormatted,
        currency: config.currency,
        competitor_name: values.competitor_name,
        competitor_price: Number(values.competitor_price),
        competitor_url: this.normalizeUrl(values.competitor_url) || "",
        message: values.message,
        consent: values.consent,
        website: values.website,
      };
    }

    async onSubmit(event) {
      event.preventDefault();
      if (this.submitting) return;

      this.clearErrors();
      this.hideStatus();

      const values = this.getValues();
      const errors = this.validate(values);

      if (Object.keys(errors).length) {
        this.showErrors(errors);
        return;
      }

      const payload = this.buildPayload(values);
      let response = null;

      this.setSubmitting(true);

      try {
        if (!window.theme || !window.theme.fetch) throw new Error("theme.fetch is not available");
        response = await window.theme.fetch.request("/price-match-request", "POST", payload);
      } catch (error) {
        console.error("[price-match] Request failed", error);
      }

      this.setSubmitting(false);

      if (response && response.success_details) {
        this.onSuccess(payload);
        return;
      }

      const errorKey = response && response.error_details && response.error_details.error_key;
      this.showStatus(this.messages[ERROR_KEY_MESSAGES[errorKey]] || this.messages.generic);
    }

    onSuccess(payload) {
      this.form.hidden = true;
      this.success.hidden = false;
      this.success.focus();

      // Analytics only: no name, email or phone.
      if (window.webengage && typeof window.webengage.track === "function") {
        window.webengage.track("Price Match Requested", {
          "Product Id": payload.product_id,
          "Variant Id": payload.variant_id,
          "Product Name": payload.product_title,
          SKU: payload.sku,
          Vendor: payload.vendor,
          Price: payload.current_price,
          "Competitor Name": payload.competitor_name,
          "Competitor Price": payload.competitor_price,
          Currency: payload.currency,
        });
      }
    }
  }

  customElements.define("price-match-request", PriceMatchRequest);
}
