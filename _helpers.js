var axios = require("axios");

var SHIPSTATION_API_KEY = process.env.SHIPSTATION_API_KEY;
var UPS_CLIENT_ID = process.env.UPS_CLIENT_ID;
var UPS_CLIENT_SECRET = process.env.UPS_CLIENT_SECRET;
var UPS_ACCOUNT_NUMBER = process.env.UPS_ACCOUNT_NUMBER;
var DAYS_THRESHOLD = process.env.DAYS_THRESHOLD || 7;

var upsToken = null;
var upsTokenExpiry = 0;

function getUPSToken() {
  if (upsToken && Date.now() < upsTokenExpiry) {
    return Promise.resolve(upsToken);
  }
  return axios.post(
    "https://onlinetools.ups.com/security/v1/oauth/token",
    "grant_type=client_credentials",
    {
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      auth: { username: UPS_CLIENT_ID, password: UPS_CLIENT_SECRET }
    }
  ).then(function(response) {
    upsToken = response.data.access_token;
    upsTokenExpiry = Date.now() + (response.data.expires_in - 300) * 1000;
    return upsToken;
  });
}

function trackUPS(trackingNumber) {
  return getUPSToken().then(function(token) {
    return axios.get(
      "https://onlinetools.ups.com/api/track/v1/details/" + trackingNumber,
      {
        headers: {
          Authorization: "Bearer " + token,
          transId: "t-" + Date.now(),
          transactionSrc: "oxiline"
        },
        params: { locale: "en_US" }
      }
    ).then(function(response) {
      var shipment = response.data && response.data.trackResponse && response.data.trackResponse.shipment;
      var pkg = shipment && shipment[0] && shipment[0]["package"] && shipment[0]["package"][0];
      if (!pkg) return { status: "Unknown", lastScan: "No data", exception: null, estimatedDelivery: null, activities: [] };

      var activities = pkg.activity || [];
      var last = activities[0];
      var lastScan = "No scans";
      if (last) {
        var d = last.date || "";
        var fd = d ? d.slice(0,4) + "-" + d.slice(4,6) + "-" + d.slice(6,8) : "";
        var desc = last.status && last.status.description ? last.status.description : "";
        var city = last.location && last.location.address && last.location.address.city ? last.location.address.city : "";
        var state = last.location && last.location.address && last.location.address.stateProvince ? last.location.address.stateProvince : "";
        lastScan = fd + " - " + desc + ", " + city + ", " + state;
      }

      var currentStatus = pkg.currentStatus || {};
      var statusType = currentStatus.type || "";
      var status = "In Transit";
      if (statusType === "D") status = "Delivered";
      else if (statusType === "X") status = "Exception";
      else if (statusType === "RS") status = "Returned to Sender";

      var exception = null;
      if (statusType === "X" || statusType === "MV") {
        exception = currentStatus.description || null;
      }

      var estimatedDelivery = null;
      var delDate = pkg.deliveryDate && pkg.deliveryDate[0] && pkg.deliveryDate[0].date;
      if (delDate) {
        estimatedDelivery = delDate.slice(0,4) + "-" + delDate.slice(4,6) + "-" + delDate.slice(6,8);
      }

      var actList = activities.slice(0, 10).map(function(a) {
        return {
          date: a.date,
          description: a.status && a.status.description ? a.status.description : "",
          city: a.location && a.location.address && a.location.address.city ? a.location.address.city : "",
          state: a.location && a.location.address && a.location.address.stateProvince ? a.location.address.stateProvince : ""
        };
      });

      return { status: status, lastScan: lastScan, exception: exception, estimatedDelivery: estimatedDelivery, activities: actList };
    }).catch(function(err) {
      var errMsg = "API error";
      if (err.response && err.response.data && err.response.data.response && err.response.data.response.errors && err.response.data.response.errors[0]) {
        errMsg = err.response.data.response.errors[0].message;
      }
      return { status: "Error", lastScan: "Failed", exception: errMsg, estimatedDelivery: null, activities: [] };
    });
  });
}

function getSSShipments(daysBack, page, pageSize) {
  var sinceDate = new Date(Date.now() - daysBack * 86400000).toISOString();
  return axios.get("https://api.shipstation.com/v2/shipments", {
    headers: { "api-key": SHIPSTATION_API_KEY },
    params: { ship_date_start: sinceDate, carrier_code: "ups", sort_by: "ship_date", sort_dir: "desc", page: page, page_size: pageSize }
  }).then(function(r) { return r.data; });
}

function getSSOrder(orderId) {
  return axios.get("https://api.shipstation.com/v2/orders/" + orderId, {
    headers: { "api-key": SHIPSTATION_API_KEY }
  }).then(function(r) { return r.data; }).catch(function() { return null; });
}

function fileClaim(claimData) {
  return getUPSToken().then(function(token) {
    return axios.post("https://onlinetools.ups.com/api/claims/v1/claims", {
      claimType: claimData.claimType === "lost" ? "LOST" : "DAMAGE",
      shipperNumber: UPS_ACCOUNT_NUMBER,
      trackingNumber: claimData.trackingNumber,
      shippingDate: claimData.shipDate,
      claimAmount: { currencyCode: "USD", monetaryValue: claimData.claimAmount },
      claimantName: "Oxiline LLC",
      claimantAddress: { addressLine: ["140 NW 37th Street"], city: "Miami", stateProvinceCode: "FL", postalCode: "33127", countryCode: "US" },
      claimantPhone: { number: "3051234567" },
      claimantEmail: "claims@oxiline.com",
      description: claimData.description
    }, {
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        transId: "c-" + Date.now(),
        transactionSrc: "oxiline"
      }
    }).then(function(r) {
      return { success: true, claimNumber: (r.data && r.data.claimNumber) || "PENDING", data: r.data };
    }).catch(function(err) {
      var errMsg = "Claims API not available";
      if (err.response && err.response.data && err.response.data.response && err.response.data.response.errors && err.response.data.response.errors[0]) {
        errMsg = err.response.data.response.errors[0].message;
      }
      return {
        success: false,
        error: errMsg,
        manualClaimData: {
          trackingNumber: claimData.trackingNumber,
          claimType: claimData.claimType,
          amount: claimData.claimAmount,
          portalUrl: "https://www.ups.com/claims"
        }
      };
    });
  });
}

function fmtAddr(s) {
  if (!s) return "N/A";
  return [s.street1, s.street2, s.city, s.state, s.postal_code].filter(Boolean).join(", ") || "N/A";
}

function sleep(ms) {
  return new Promise(function(resolve) { setTimeout(resolve, ms); });
}

module.exports = {
  getUPSToken: getUPSToken,
  trackUPS: trackUPS,
  getSSShipments: getSSShipments,
  getSSOrder: getSSOrder,
  fileClaim: fileClaim,
  fmtAddr: fmtAddr,
  sleep: sleep,
  DAYS_THRESHOLD: DAYS_THRESHOLD
};
