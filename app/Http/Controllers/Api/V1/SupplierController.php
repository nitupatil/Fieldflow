<?php
namespace App\Http\Controllers\Api\V1;
use App\Http\Controllers\Controller;
use App\Models\Supplier;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
class SupplierController extends Controller
{
    public function index(Request $request)
    {
        return Supplier::query()->when($request->filled('search'),function($q)use($request){$v='%'.$request->string('search')->trim().'%';$q->where(fn($w)=>$w->where('name','like',$v)->orWhere('phone','like',$v)->orWhere('code','like',$v));})
            ->when($request->filled('status'),fn($q)=>$q->where('status',$request->string('status')))
            ->orderBy('name')->paginate(min((int)$request->input('per_page',20),100));
    }
    public function store(Request $request)
    {
        $data=$request->validate(['name'=>['required','string','max:160'],'contact_person'=>['nullable','string','max:120'],'phone'=>['nullable','string','max:20'],'email'=>['nullable','email'],'gstin'=>['nullable','string','size:15'],'address'=>['nullable','string'],'opening_balance'=>['sometimes','numeric'],'status'=>['sometimes','in:active,inactive']]);
        $supplier=Supplier::create($data+['code'=>'SUP-TMP-'.Str::upper(Str::random(8))]);
        $supplier->update(['code'=>'SUP-'.str_pad((string)$supplier->id,6,'0',STR_PAD_LEFT)]);
        return response()->json($supplier,201);
    }
    public function show(Supplier $supplier){return $supplier->load('purchaseOrders');}
    public function update(Request $request,Supplier $supplier)
    {
        $supplier->update($request->validate(['name'=>['sometimes','required','string','max:160'],'contact_person'=>['nullable','string','max:120'],'phone'=>['nullable','string','max:20'],'email'=>['nullable','email'],'gstin'=>['nullable','string','size:15'],'address'=>['nullable','string'],'opening_balance'=>['sometimes','numeric'],'status'=>['sometimes','in:active,inactive']]));
        return $supplier->refresh();
    }
}