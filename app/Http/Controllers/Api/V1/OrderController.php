<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Models\Customer;
use App\Models\InventoryLocation;
use App\Models\Order;
use App\Models\Product;
use App\Models\StockBalance;
use App\Models\StockReservation;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;
class OrderController extends Controller
{
    public function index(Request $request)
    {
        return Order::with(['customer:id,code,name,phone','items.product:id,sku,name'])
            ->when($request->filled('status'),fn($q)=>$q->where('status',$request->string('status')))
            ->when($request->filled('payment_status'),fn($q)=>$q->where('payment_status',$request->string('payment_status')))
            ->when($request->filled('customer_id'),fn($q)=>$q->where('customer_id',$request->integer('customer_id')))
            ->orderByDesc('id')->paginate(min((int)$request->input('per_page',20),100));
    }
    public function store(Request $request)
    {
        $data=$request->validate([
            'customer_id'=>['required','exists:customers,id'],'customer_address_id'=>['nullable','exists:customer_addresses,id'],
            'source'=>['sometimes','in:admin,whatsapp,phone,walk_in,other'],'delivery_date'=>['nullable','date'],
            'customer_note'=>['nullable','string'],'internal_note'=>['nullable','string'],
            'items'=>['required','array','min:1'],'items.*.product_id'=>['required','distinct','exists:products,id'],
            'items.*.quantity'=>['required','numeric','gt:0'],'items.*.unit_price'=>['nullable','numeric','gte:0'],
            'items.*.tax_rate'=>['sometimes','numeric','between:0,100'],'items.*.discount_amount'=>['sometimes','numeric','gte:0'],
        ]);
        $order=DB::transaction(function()use($data,$request){
            $customer=Customer::whereKey($data['customer_id'])->lockForUpdate()->firstOrFail();
            if($customer->status!=='active')throw ValidationException::withMessages(['customer_id'=>['This customer is not active.']]);
            if(!empty($data['customer_address_id']) && !$customer->addresses()->whereKey($data['customer_address_id'])->exists())throw ValidationException::withMessages(['customer_address_id'=>['Address does not belong to this customer.']]);
            $subtotal=0;$discount=0;$taxTotal=0;$lines=[];
            foreach($data['items'] as $line){
                $product=Product::whereKey($line['product_id'])->where('status','active')->firstOrFail();
                $customerPrice=$customer->productPrices()->where('product_id',$product->id)->whereDate('valid_from','<=',today())->where(fn($q)=>$q->whereNull('valid_until')->orWhereDate('valid_until','>=',today()))->orderByDesc('valid_from')->value('unit_price');
                $defaultPrice=$product->prices()->whereDate('valid_from','<=',today())->where(fn($q)=>$q->whereNull('valid_until')->orWhereDate('valid_until','>=',today()))->orderByDesc('valid_from')->value('price');
                $price=(float)($line['unit_price']??$customerPrice??$defaultPrice??0);
                if($price<=0)throw ValidationException::withMessages(['items'=>["A valid price is required for {$product->name}."]]);
                $qty=(float)$line['quantity'];$lineDiscount=(float)($line['discount_amount']??0);
                $base=round($qty*$price,2);if($lineDiscount>$base)throw ValidationException::withMessages(['items'=>['Line discount cannot exceed line value.']]);
                $tax=round(($base-$lineDiscount)*(($line['tax_rate']??0)/100),2);
                $lineTotal=$base-$lineDiscount+$tax;$subtotal+=$base;$discount+=$lineDiscount;$taxTotal+=$tax;
                $lines[]=['product_id'=>$product->id,'quantity'=>$qty,'dispatched_quantity'=>0,'unit_price'=>$price,'tax_rate'=>$line['tax_rate']??0,'discount_amount'=>$lineDiscount,'line_total'=>$lineTotal];
            }
            $order=Order::create([
                'order_number'=>'ORD-TMP-'.Str::upper(Str::random(8)),'customer_id'=>$customer->id,
                'customer_address_id'=>$data['customer_address_id']??null,'created_by'=>$request->user()->id,
                'source'=>$data['source']??'admin','status'=>'draft','payment_status'=>'unpaid','ordered_at'=>now(),
                'delivery_date'=>$data['delivery_date']??null,'subtotal'=>$subtotal,'discount_total'=>$discount,
                'tax_total'=>$taxTotal,'grand_total'=>$subtotal-$discount+$taxTotal,
                'customer_note'=>$data['customer_note']??null,'internal_note'=>$data['internal_note']??null,
            ]);
            $order->update(['order_number'=>'AQ-'.now()->format('ym').'-'.str_pad((string)$order->id,7,'0',STR_PAD_LEFT)]);
            $order->items()->createMany($lines);
            $order->statusHistory()->create(['from_status'=>null,'to_status'=>'draft','changed_by'=>$request->user()->id,'changed_at'=>now()]);
            return $order->load(['customer','address','items.product']);
        });
        return response()->json($order,201);
    }
    public function show(Order $order){return $order->load(['customer','address','items.product','statusHistory','reservations']);}
    public function confirm(Request $request,Order $order)
    {
        $confirmed=DB::transaction(function()use($request,$order){
            $locked=Order::whereKey($order->id)->lockForUpdate()->with('items')->firstOrFail();
            if($locked->status!=='draft')throw ValidationException::withMessages(['status'=>['Only draft orders can be confirmed.']]);
            $location=InventoryLocation::where('code','WH-MAIN')->where('is_active',true)->firstOrFail();
            foreach($locked->items as $item){
                $balance=StockBalance::where('location_id',$location->id)->where('product_id',$item->product_id)->lockForUpdate()->first();
                $onHand=(float)($balance?->quantity??0);
                $reserved=(float)StockReservation::where('location_id',$location->id)->where('product_id',$item->product_id)->where('status','active')->sum('quantity');
                $available=$onHand-$reserved;
                if($available+0.0001<(float)$item->quantity)throw ValidationException::withMessages(['stock'=>["Insufficient available stock for product ID {$item->product_id}. Available: {$available}. Required: {$item->quantity}."]]);
                $locked->reservations()->create(['order_item_id'=>$item->id,'product_id'=>$item->product_id,'location_id'=>$location->id,'quantity'=>$item->quantity,'status'=>'active','reserved_at'=>now()]);
            }
            $locked->update(['status'=>'confirmed']);
            $locked->statusHistory()->create(['from_status'=>'draft','to_status'=>'confirmed','changed_by'=>$request->user()->id,'changed_at'=>now()]);
            return $locked;
        });
        return $confirmed->refresh()->load(['customer','items.product','reservations']);
    }
    public function cancel(Request $request,Order $order)
    {
        $cancelled=DB::transaction(function()use($request,$order){
            $locked=Order::whereKey($order->id)->lockForUpdate()->firstOrFail();
            if(!in_array($locked->status,['draft','confirmed'],true))throw ValidationException::withMessages(['status'=>['Only draft or confirmed orders can be cancelled in this workflow.']]);
            $from=$locked->status;
            $locked->reservations()->where('status','active')->update(['status'=>'released','released_at'=>now()]);
            $locked->update(['status'=>'cancelled']);
            $locked->statusHistory()->create(['from_status'=>$from,'to_status'=>'cancelled','changed_by'=>$request->user()->id,'note'=>$request->input('reason'),'changed_at'=>now()]);
            return $locked;
        });
        return $cancelled->refresh()->load(['customer','items.product','reservations']);
    }
}