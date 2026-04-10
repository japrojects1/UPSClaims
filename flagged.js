var helpers = require("./_helpers");

module.exports = function(req, res) {
  var daysBack = parseInt(req.query.days_back) || 30;
  var threshold = parseInt(req.query.threshold) || parseInt(helpers.DAYS_THRESHOLD);

  var allShipments = [];
  var page = 1;

  function fetchPage() {
    return helpers.getSSShipments(daysBack, page, 100).then(function(data) {
      var shipments = data.shipments || [];
      allShipments = allShipments.concat(shipments);
      if (shipments.length === 100 && page < 10) {
        page++;
        return fetchPage();
      }
    });
  }

  fetchPage().then(function() {
    var flagged = [];
    var index = 0;

    function processNext() {
      if (index >= allShipments.length) {
        return res.json({ total: allShipments.length, flagged: flagged.length, threshold: threshold, shipments: flagged });
      }

      var sh = allShipments[index];
      index++;
      var tn = sh.tracking_number;
      if (!tn) return processNext();

      var sd = sh.ship_date ? sh.ship_date.split("T")[0] : "";
      var dit = Math.floor((Date.now() - new Date(sd).getTime()) / 86400000);
      if (dit < threshold) return processNext();

      return helpers.trackUPS(tn).then(function(tr) {
        if (tr.status === "Delivered") return processNext();

        var orderPromise = sh.order_id ? helpers.getSSOrder(sh.order_id) : Promise.resolve(null);
        return orderPromise.then(function(od) {
          var fr = "";
          if (tr.status === "Exception") fr = "UPS Exception - " + (tr.exception || "Unknown");
          else if (tr.status === "Returned to Sender") fr = "Returned to Sender";
          else fr = "Exceeded transit threshold (" + dit + " days)";

          var items = [];
          if (od && od.items) {
            items = od.items.map(function(i) {
              return { name: i.name || "Unknown", qty: i.quantity || 1, sku: i.sku || "N/A", unitPrice: i.unit_price || 0 };
            });
          }

          var custName = "N/A", custEmail = "N/A", custAddr = "N/A";
          if (od && od.ship_to) {
            custName = od.ship_to.name || "N/A";
            custEmail = od.customer_email || "N/A";
            custAddr = helpers.fmtAddr(od.ship_to);
          } else if (sh.ship_to) {
            custName = sh.ship_to.name || "N/A";
            custAddr = helpers.fmtAddr(sh.ship_to);
          }

          flagged.push({
            id: sh.shipment_id || ("SHP-" + tn.slice(-6)),
            orderNumber: (od && od.order_number) || sh.order_number || "N/A",
            trackingNumber: tn,
            carrier: "ups",
            shipDate: sd,
            estimatedDelivery: tr.estimatedDelivery || "Unknown",
            orderValue: (od && od.order_total) || sh.insurance_value || 0,
            items: items,
            customer: { name: custName, email: custEmail, address: custAddr },
            upsStatus: tr.status,
            upsLastScan: tr.lastScan,
            upsException: tr.exception,
            daysInTransit: dit,
            flagReason: fr,
            activities: tr.activities || []
          });

          return helpers.sleep(300).then(processNext);
        });
      });
    }

    return processNext();
  }).catch(function(err) {
    res.status(500).json({ error: err.message });
  });
};
