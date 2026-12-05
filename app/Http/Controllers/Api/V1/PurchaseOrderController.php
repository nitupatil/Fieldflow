<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Models\InventoryLocation;
use App\Models\PurchaseOrder;
use App\Models\StockBalance;
use App\Models\StockMovement;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;
use Illuminate\Support\Str;
class PurchaseOrderController extends Controller
{
    public function index(Request $request)
    {
        return PurchaseOrder::with(['supplier:id,code,name','items.product:id,sku,name'])
            ->when($request->filled('status'),fn($q)=>$q->where('status',$request->string('status')))
            ->when($request->filled('supplier_id'),fn($q)=>$q->where('supplier_id',$request->integer('supplier_id')))
            ->orderByDesc('id')->paginate(min((int)$request->input('per_page',20),100));
    }
    public function store(Request $request)
    {
        $data=$request->validate([
            'supplier_id'=>['required','exists:suppliers,id'],'order_date'=>['required','date'],'expected_date'=>['nullable','date','after_or_equal:order_date'],
            'supplier_reference'=>['nullable','string','max:80'],'notes'=>['nullable','string'],
            'items'=>['required','array','min:1'],'items.*.product_id'=>['required','distinct','exists:products,id'],
            'items.*.quantity'=>['required','numeric','gt:0'],'items.*.unit_cost'=>['required','numeric','gte:0'],
            'items.*.tax_rate'=>['sometimes','numeric','between:0,100'],
        ]);
        $po=DB::transaction(function()use($data,$request){
            $subtotal=0;$taxTotal=0;
            foreach($data['items'] as &$item){$base=round($item['quantity']*$item['unit_cost'],2);$tax=round($base*(($item['tax_rate']??0)/100),2);$item['line_total']=$base+$tax;$subtotal+=$base;$taxTotal+=$tax;}unset($item);
            $po=PurchaseOrder::create([
                'order_number'=>'PO-TMP-'.Str::upper(Str::random(8)),'supplier_id'=>$data['supplier_id'],'created_by'=>$request->user()->id,
                'status'=>'draft','order_date'=>$data['order_date'],'expected_date'=>$data['expected_date']??null,
                'supplier_reference'=>$data['supplier_reference']??null,'notes'=>$data['notes']??null,
                'subtotal'=>$subtotal,'tax_total'=>$taxTotal,'grand_total'=>$subtotal+$taxTotal,
            ]);
            $po->update(['order_number'=>'PO-'.now()->format('ym').'-'.str_pad((string)$po->id,6,'0',STR_PAD_LEFT)]);
            foreach($data['items'] as $item)$po->items()->create($item);
            return $po->load(['supplier','items.product']);
        });
        return response()->json($po,201);
    }
    public function show(PurchaseOrder $purchaseOrder){return $purchaseOrder->load(['supplier','items.product','receipts.items']);}
    public function approve(Request $request,PurchaseOrder $purchaseOrder)
    {
        $approved=DB::transaction(function()use($purchaseOrder){
            $po=PurchaseOrder::whereKey($purchaseOrder->id)->lockForUpdate()->firstOrFail();
            abort_unless($po->status==='draft',422,'Only draft purchase orders can be approved.');
            $po->update(['status'=>'approved']);
            return $po;
        });
        return $approved->refresh()->load(['supplier','items.product']);
    }
    public function receive(Request $request,PurchaseOrder $purchaseOrder)
    {
        $data=$request->validate([
            'location_id'=>['required','exists:inventory_locations,id'],'received_at'=>['nullable','date'],
            'supplier_delivery_note'=>['nullable','string','max:80'],'notes'=>['nullable','string'],
            'items'=>['required','array','min:1'],'items.*.purchase_order_item_id'=>['required','distinct','exists:purchase_order_items,id'],
            'items.*.quantity'=>['required','numeric','gt:0'],
        ]);
        $receipt=DB::transaction(function()use($data,$purchaseOrder,$request){
            $po=PurchaseOrder::whereKey($purchaseOrder->id)->lockForUpdate()->with('items')->firstOrFail();
            if(!in_array($po->status,['approved','partially_received'],true))throw ValidationException::withMessages(['status'=>['This purchase order is not open for receipt.']]);
            $location=InventoryLocation::whereKey($data['location_id'])->where('is_active',true)->firstOrFail();
            $receipt=$po->receipts()->create([
                'receipt_number'=>'GRN-TMP-'.Str::upper(Str::random(8)),'location_id'=>$location->id,
                'received_by'=>$request->user()->id,'received_at'=>$data['received_at']??now(),
                'supplier_delivery_note'=>$data['supplier_delivery_note']??null,'notes'=>$data['notes']??null,
            ]);
            $receipt->update(['receipt_number'=>'GRN-'.now()->format('ym').'-'.str_pad((string)$receipt->id,6,'0',STR_PAD_LEFT)]);
            foreach($data['items'] as $line){
                $poItem=$po->items->firstWhere('id',$line['purchase_order_item_id']);
                if(!$poItem || (float)$poItem->received_quantity+(float)$line['quantity']>(float)$poItem->quantity){
                    throw ValidationException::withMessages(['items'=>['Receipt quantity exceeds the remaining purchase order quantity.']]);
                }
                $qty=(float)$line['quantity'];$oldQty=(float)$poItem->received_quantity;
                $receipt->items()->create(['purchase_order_item_id'=>$poItem->id,'product_id'=>$poItem->product_id,'quantity'=>$qty,'unit_cost'=>$poItem->unit_cost]);
                $balance=StockBalance::where('location_id',$location->id)->where('product_id',$poItem->product_id)->lockForUpdate()->first();
                if(!$balance){$balance=StockBalance::create(['location_id'=>$location->id,'product_id'=>$poItem->product_id,'quantity'=>0,'average_unit_cost'=>0]);}
                $newQty=(float)$balance->quantity+$qty;
                $avg=$newQty>0?(((float)$balance->quantity*(float)$balance->average_unit_cost)+($qty*(float)$poItem->unit_cost))/$newQty:0;
                $balance->update(['quantity'=>$newQty,'average_unit_cost'=>$avg]);
                $poItem->update(['received_quantity'=>$oldQty+$qty]);
                StockMovement::create([
                    'movement_number'=>'MOV-'.Str::uuid(),'product_id'=>$poItem->product_id,'to_location_id'=>$location->id,
                    'movement_type'=>'receipt','quantity'=>$qty,'unit_cost'=>$poItem->unit_cost,
                    'reference_type'=>'goods_receipt','reference_id'=>$receipt->id,'created_by'=>$request->user()->id,
                    'occurred_at'=>$data['received_at']??now(),
                ]);
            }
            $po->refresh()->load('items');
            $allReceived=$po->items->every(fn($i)=>(float)$i->received_quantity >= (float)$i->quantity);
            $anyReceived=$po->items->contains(fn($i)=>(float)$i->received_quantity>0);
            $po->update(['status'=>$allReceived?'received':($anyReceived?'partially_received':'approved')]);
            return $receipt->load(['items','purchaseOrder.supplier']);
        });
        return response()->json($receipt,201);
    }
}